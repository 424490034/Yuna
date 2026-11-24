/**
 * workspaceSearchIndexCore — 文件名/路径搜索倒排候选索引（纯核心，无 IO）。
 *
 * 以「字符 → 文件位图」有界倒排索引先缩小候选：模糊搜索要求查询每个字符都出现在
 * 文件路径中，故字符位图交集必然覆盖全部真实命中；最终排序仍由 fuzzyFileSearchCore
 * 精确评分决定，语义不变。高频字符不参与收窄，候选占比过高时交上层启用有界评分，
 * 避免候选几乎等于全量仍做 O(n) 评分。索引随最新清单差量同步（增/删修补位图），
 * 降级或无法收窄时返回 null 由调用方回退；文件数/位图桶数/空洞重建阈值均受控。
 */

import type { PreparedQuery } from './fuzzyFileSearchCore';

/** 倒排索引默认文件数上限（与快速打开文件清单上限一致），超限即降级回退全量扫描 */
export const SEARCH_INDEX_MAX_FILES = 50000;

/** 持久化快照格式版本：格式变化时递增，旧快照按版本校验自动重建 */
export const SEARCH_INDEX_SNAPSHOT_VERSION = 1;

/** 参与倒排的字符集合（其余字符不做过滤，避免漏掉不常见字符命中的真实结果） */
const INDEXED_CHARS = new Set('abcdefghijklmnopqrstuvwxyz0123456789/._-'.split(''));

/** 收窄结果原因：正常收窄 / 高频字符 / 候选过大 / 降级 / 无可索引字符 */
export type SearchNarrowReason = 'index' | 'high-frequency' | 'oversized' | 'degraded' | 'no-indexable-char';

/** 收窄结果：paths 为 null 表示无法收窄需回退；oversized 提示上层启用有界评分 */
export interface WorkspaceSearchNarrowResult {
  /** 候选相对路径（无顺序保证）；null 表示回退全量 */
  paths: string[] | null;
  /** 位图交集的候选数 */
  candidateCount: number;
  /** 候选占已索引文件比例（0-1） */
  ratio: number;
  /** 是否建议上层启用有界评分（高频字符或候选占比过高） */
  oversized: boolean;
  /** 收窄决策原因 */
  reason: SearchNarrowReason;
}

/** 索引工厂选项（阈值均可配置，缺省值面向快速打开交互） */
export interface WorkspaceSearchIndexOptions {
  /** 文件数上限（缺省 SEARCH_INDEX_MAX_FILES） */
  maxFiles?: number;
  /** 字符文档频率达到该比例视为高频字符，不参与收窄（缺省 0.9） */
  highFrequencyRatio?: number;
  /** 候选占比达到该值视为候选过大（缺省 0.5） */
  oversizedRatio?: number;
  /** 判定候选过大的最小文件数，小目录不启用有界策略（缺省 4000） */
  oversizedMinFiles?: number;
  /** 空洞压缩阈值：删除数超过该值才压缩（缺省 1024） */
  compactHoleThreshold?: number;
  /** 空洞压缩比例：删除数超过存活数 × 该值才压缩（缺省 1） */
  compactRatio?: number;
  /** 增量变更占比达到该值改为一次性重建（缺省 0.5） */
  rebuildChurnRatio?: number;
}

/** 已解析生效的索引选项（缺省值已填充，供指纹与快照校验使用） */
export interface ResolvedWorkspaceSearchIndexOptions {
  /** 文件数上限 */
  maxFiles: number;
  /** 高频字符阈值比例 */
  highFrequencyRatio: number;
  /** 候选过大阈值比例 */
  oversizedRatio: number;
  /** 候选过大的最小文件数 */
  oversizedMinFiles: number;
  /** 空洞压缩删除阈值 */
  compactHoleThreshold: number;
  /** 空洞压缩存活比例 */
  compactRatio: number;
  /** 增量改判重建比例 */
  rebuildChurnRatio: number;
}

/** 倒排索引可持久化快照（仅相对路径与位图，不含绝对根路径） */
export interface WorkspaceSearchIndexSnapshot {
  /** 快照格式版本 */
  version: number;
  /** 构建时文件数上限（与恢复方一致才可复用） */
  maxFiles: number;
  /** 按位图位下标排列的相对路径 */
  paths: string[];
  /** 字符 → 位图（长度 = ceil(maxFiles / 32)） */
  postings: Record<string, Uint32Array>;
  /** 字符 → 文档频率 */
  docFreq: Record<string, number>;
}

/** 倒排候选索引接口 */
export interface WorkspaceSearchIndex {
  /** 与最新工作区文件清单差量同步；返回是否发生实际变化（同清单快速跳过） */
  sync(paths: readonly string[]): boolean;
  /** 返回候选收窄结果；paths=null 表示无法收窄需回退全量扫描 */
  narrow(query: PreparedQuery): WorkspaceSearchNarrowResult;
  /** 当前已索引文件数 */
  size(): number;
  /** 是否已降级（降级后 narrow 恒 path=null） */
  degraded(): boolean;
  /** 清空索引与降级标记 */
  clear(): void;
  /** 导出可持久化快照；降级或空索引返回 null */
  snapshot(): WorkspaceSearchIndexSnapshot | null;
  /** 导入快照；版本/规模/位图/文档频率不合法时返回 false 且不修改当前状态 */
  restore(snapshot: WorkspaceSearchIndexSnapshot): boolean;
}

/** 路径归一：反斜杠转正斜杠并小写（与查询分片归一保持同一字符空间） */
function canonicalize(text: string): string {
  return text.replace(/\\/g, '/').toLowerCase();
}

/**
 * 可搜索文本：嵌套文件等于评分用的 description+分隔符+label；
 * 根级文件补一个前导分隔符，使索引文本始终是评分文本的超集（只多不少，绝不漏匹配）。
 */
function searchableText(target: string): string {
  const canonical = canonicalize(target);
  return canonical.includes('/') ? canonical : `/${canonical}`;
}

/** 取字符最低置位对应的位下标（0~31） */
function lowBitIndex(word: number): number {
  return 31 - Math.clz32(word & -word);
}

/** 判定位图是否存在超出文件数的有效位（路径与位图错位/损坏） */
function hasBitsBeyond(bits: Uint32Array, docCount: number): boolean {
  const fullWords = docCount >>> 5;
  const tailBits = docCount & 31;
  for (let wordIndex = 0; wordIndex < bits.length; wordIndex += 1) {
    if (wordIndex < fullWords) {
      continue;
    }
    if (wordIndex === fullWords) {
      const allowedMask = tailBits === 0 ? 0 : (1 << tailBits) - 1;
      if ((bits[wordIndex] & ~allowedMask) !== 0) {
        return true;
      }
      continue;
    }
    if (bits[wordIndex] !== 0) {
      return true;
    }
  }
  return false;
}

/** 统计位图中置位数（候选总数） */
function popCount(bits: Uint32Array): number {
  let total = 0;
  for (const word of bits) {
    let value = word;
    while (value !== 0) {
      value &= value - 1;
      total += 1;
    }
  }
  return total;
}

/** 解析非负数值选项，非法值回退缺省 */
function resolveNumber(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** 解析生效选项（填充缺省值；持久化指纹与快照校验统一使用该结果） */
export function resolveWorkspaceSearchIndexOptions(
  options?: WorkspaceSearchIndexOptions,
): ResolvedWorkspaceSearchIndexOptions {
  return {
    maxFiles: options?.maxFiles && options.maxFiles > 0 ? options.maxFiles : SEARCH_INDEX_MAX_FILES,
    highFrequencyRatio: resolveNumber(options?.highFrequencyRatio, 0.9),
    oversizedRatio: resolveNumber(options?.oversizedRatio, 0.5),
    oversizedMinFiles: resolveNumber(options?.oversizedMinFiles, 4000),
    compactHoleThreshold: resolveNumber(options?.compactHoleThreshold, 1024),
    compactRatio: resolveNumber(options?.compactRatio, 1),
    rebuildChurnRatio: resolveNumber(options?.rebuildChurnRatio, 0.5),
  };
}

/**
 * 创建有界倒排候选索引。
 * @param options 文件数上限与自适应阈值
 */
export function createWorkspaceSearchIndex(options?: WorkspaceSearchIndexOptions): WorkspaceSearchIndex {
  const {
    maxFiles,
    highFrequencyRatio,
    oversizedRatio,
    oversizedMinFiles,
    compactHoleThreshold,
    compactRatio,
    rebuildChurnRatio,
  } = resolveWorkspaceSearchIndexOptions(options);
  // 位图字数：每个字符桶固定该长度，桶数受 INDEXED_CHARS 限制，内存上限由此保证
  const wordCount = Math.max(1, Math.ceil(maxFiles / 32));

  let nextId = 0;
  let removedCount = 0;
  let degradedFlag = false;
  let lastPaths: readonly string[] = [];
  const pathToId = new Map<string, number>();
  const pathById = new Map<number, string>();
  const postings = new Map<string, Uint32Array>();
  const docFreq = new Map<string, number>();

  /** 重置全部索引状态（不影响降级标记） */
  function clearInternal(): void {
    nextId = 0;
    removedCount = 0;
    lastPaths = [];
    pathToId.clear();
    pathById.clear();
    postings.clear();
    docFreq.clear();
  }

  /** 取字符位图桶（按需分配固定长度的位图） */
  function bucketFor(char: string): Uint32Array {
    const existing = postings.get(char);
    if (existing) {
      return existing;
    }
    const created = new Uint32Array(wordCount);
    postings.set(char, created);
    return created;
  }

  /** 索引单个文件的全部可索引字符（同字符只记一次，并维护文档频率） */
  function addPath(target: string): void {
    if (pathToId.has(target)) {
      return;
    }
    if (nextId >= maxFiles) {
      degradedFlag = true;
      return;
    }
    const id = nextId;
    nextId += 1;
    pathToId.set(target, id);
    pathById.set(id, target);
    const seen = new Set<string>();
    for (const char of searchableText(target)) {
      if (!INDEXED_CHARS.has(char) || seen.has(char)) {
        continue;
      }
      seen.add(char);
      docFreq.set(char, (docFreq.get(char) ?? 0) + 1);
      const wordIndex = id >>> 5;
      bucketFor(char)[wordIndex] |= 1 << (id & 31);
    }
  }

  /** 从位图中清除单个文件（按原路径重算字符后清位并回退文档频率） */
  function removePath(target: string): void {
    const id = pathToId.get(target);
    if (id === undefined) {
      return;
    }
    for (const char of searchableText(target)) {
      if (!INDEXED_CHARS.has(char)) {
        continue;
      }
      const bits = postings.get(char);
      if (bits) {
        bits[id >>> 5] &= ~(1 << (id & 31));
      }
      const freq = docFreq.get(char) ?? 0;
      if (freq <= 1) {
        docFreq.delete(char);
      } else {
        docFreq.set(char, freq - 1);
      }
    }
    pathToId.delete(target);
    pathById.delete(id);
    removedCount += 1;
  }

  /** 紧凑重建：按存活文件重排 id，回收删除产生的空洞（保留上次清单以维持同清单快路径） */
  function compact(): void {
    const live: string[] = [];
    for (const target of pathById.values()) {
      live.push(target);
    }
    const previousList = lastPaths;
    clearInternal();
    for (const target of live) {
      addPath(target);
    }
    lastPaths = previousList;
  }

  /** 按完整清单重建（大改动时比逐条增删更省） */
  function rebuild(paths: readonly string[]): void {
    clearInternal();
    for (const target of paths) {
      addPath(target);
    }
  }

  /** 判定清单是否与上次同步完全一致（顺序敏感，同一引用比较可快速跳过） */
  function isSameList(paths: readonly string[]): boolean {
    if (paths.length !== lastPaths.length) {
      return false;
    }
    for (let index = 0; index < paths.length; index += 1) {
      if (paths[index] !== lastPaths[index]) {
        return false;
      }
    }
    return true;
  }

  /** 与最新清单差量同步；返回是否发生实际变化（供持久化判定） */
  function sync(paths: readonly string[]): boolean {
    if (isSameList(paths)) {
      return false;
    }
    if (paths.length > maxFiles) {
      clearInternal();
      degradedFlag = true;
      lastPaths = paths.slice();
      return true;
    }
    // 文件数回落上限内时解除降级并重建
    if (degradedFlag) {
      clearInternal();
      degradedFlag = false;
    }
    const next = new Set(paths);
    let removals = 0;
    for (const target of pathToId.keys()) {
      if (!next.has(target)) {
        removals += 1;
      }
    }
    let additions = 0;
    for (const target of next) {
      if (!pathToId.has(target)) {
        additions += 1;
      }
    }
    // 大改动（整体替换/批量增删）一次性重建，限制逐条维护开销
    const churn = removals + additions;
    const churnBase = Math.max(pathToId.size, next.size);
    if (churn > 0 && churn >= Math.max(1, Math.ceil(churnBase * rebuildChurnRatio))) {
      rebuild(paths);
      lastPaths = paths.slice();
      return true;
    }
    for (const target of [...pathToId.keys()]) {
      if (!next.has(target)) {
        removePath(target);
      }
    }
    // 新增前若 id 空间不足（删除空洞过多）先紧凑，避免误降级
    if (additions > 0 && nextId + additions > maxFiles) {
      compact();
    }
    for (const target of next) {
      if (!pathToId.has(target)) {
        addPath(target);
      }
    }
    // 删除达到配置阈值时紧凑，保持 id 空间与位图遍历有界
    const liveCount = pathToId.size;
    if (removedCount > compactHoleThreshold && removedCount > liveCount * compactRatio) {
      compact();
    }
    lastPaths = paths.slice();
    return true;
  }

  /** 查询收窄：只对选择性字符求交集，高频字符不参与；候选占比过高交上层有界评分 */
  function narrow(query: PreparedQuery): WorkspaceSearchNarrowResult {
    if (degradedFlag) {
      return { paths: null, candidateCount: 0, ratio: 0, oversized: false, reason: 'degraded' };
    }
    // 多词分片每片都需命中，故取全部分片字符的并集作为必要条件
    const pieces = query.values && query.values.length > 1
      ? query.values.map((piece) => piece.normalizedLowercase)
      : [query.normalizedLowercase];
    const required = new Set<string>();
    for (const piece of pieces) {
      for (const char of canonicalize(piece)) {
        if (INDEXED_CHARS.has(char)) {
          required.add(char);
        }
      }
    }
    // 无可索引字符（全为非 ASCII 等）时无法收窄，回退全量扫描
    if (required.size === 0) {
      return { paths: null, candidateCount: 0, ratio: 0, oversized: false, reason: 'no-indexable-char' };
    }
    const size = pathToId.size;
    if (size === 0) {
      return { paths: [], candidateCount: 0, ratio: 0, oversized: false, reason: 'index' };
    }
    const highFrequencyThreshold = Math.max(1, Math.ceil(size * highFrequencyRatio));
    let result: Uint32Array | null = null;
    let usedChars = 0;
    for (const char of required) {
      const bits = postings.get(char);
      if (!bits) {
        return { paths: [], candidateCount: 0, ratio: 0, oversized: false, reason: 'index' };
      }
      // 高频字符几乎覆盖全量，参与交集不缩窄范围，直接跳过
      if ((docFreq.get(char) ?? 0) >= highFrequencyThreshold) {
        continue;
      }
      usedChars += 1;
      if (!result) {
        result = bits.slice();
      } else {
        for (let index = 0; index < result.length; index += 1) {
          result[index] &= bits[index];
        }
      }
    }
    if (usedChars === 0 || !result) {
      return {
        paths: null,
        candidateCount: size,
        ratio: 1,
        oversized: size >= oversizedMinFiles,
        reason: 'high-frequency',
      };
    }
    const candidateCount = popCount(result);
    if (candidateCount === 0) {
      return { paths: [], candidateCount: 0, ratio: 0, oversized: false, reason: 'index' };
    }
    const ratio = candidateCount / size;
    // 候选几乎等于全量时不物化候选集，交上层用前缀/后缀/长度/采样有界评分
    if (size >= oversizedMinFiles && ratio >= oversizedRatio) {
      return { paths: null, candidateCount, ratio, oversized: true, reason: 'oversized' };
    }
    const out: string[] = [];
    for (let wordIndex = 0; wordIndex < result.length; wordIndex += 1) {
      let word = result[wordIndex];
      while (word !== 0) {
        const id = wordIndex * 32 + lowBitIndex(word);
        const target = pathById.get(id);
        if (target !== undefined) {
          out.push(target);
        }
        word &= word - 1;
      }
    }
    return { paths: out, candidateCount, ratio, oversized: false, reason: 'index' };
  }

  /** 导出可持久化快照：先压缩空洞保证路径下标与位图位一一对应 */
  function snapshot(): WorkspaceSearchIndexSnapshot | null {
    if (degradedFlag || pathToId.size === 0) {
      return null;
    }
    if (removedCount > 0) {
      compact();
    }
    const paths: string[] = [];
    for (let id = 0; id < nextId; id += 1) {
      const target = pathById.get(id);
      if (target === undefined) {
        return null;
      }
      paths.push(target);
    }
    const postingsOut: Record<string, Uint32Array> = {};
    for (const [char, bits] of postings) {
      const copy = new Uint32Array(bits.length);
      copy.set(bits);
      postingsOut[char] = copy;
    }
    const docFreqOut: Record<string, number> = {};
    for (const [char, freq] of docFreq) {
      docFreqOut[char] = freq;
    }
    return { version: SEARCH_INDEX_SNAPSHOT_VERSION, maxFiles, paths, postings: postingsOut, docFreq: docFreqOut };
  }

  /** 导入快照：结构/规模/位图/文档频率全部校验通过后再整体替换 */
  function restore(input: WorkspaceSearchIndexSnapshot): boolean {
    if (!input || input.version !== SEARCH_INDEX_SNAPSHOT_VERSION) {
      return false;
    }
    if (input.maxFiles !== maxFiles || !Array.isArray(input.paths) || input.paths.length > maxFiles) {
      return false;
    }
    const paths = input.paths;
    const docCount = paths.length;
    const nextPathById = new Map<number, string>();
    const nextPathToId = new Map<string, number>();
    for (let id = 0; id < docCount; id += 1) {
      const target = paths[id];
      if (typeof target !== 'string' || target.length === 0 || nextPathToId.has(target)) {
        return false;
      }
      nextPathById.set(id, target);
      nextPathToId.set(target, id);
    }
    const postingsRaw = input.postings;
    const docFreqRaw = input.docFreq;
    if (!postingsRaw || typeof postingsRaw !== 'object' || !docFreqRaw || typeof docFreqRaw !== 'object') {
      return false;
    }
    const nextPostings = new Map<string, Uint32Array>();
    const nextDocFreq = new Map<string, number>();
    for (const [char, bits] of Object.entries(postingsRaw)) {
      if (char.length !== 1 || !INDEXED_CHARS.has(char) || !(bits instanceof Uint32Array)) {
        return false;
      }
      if (bits.length !== wordCount) {
        return false;
      }
      const copy = new Uint32Array(wordCount);
      copy.set(bits);
      if (hasBitsBeyond(copy, docCount)) {
        return false;
      }
      const freq = popCount(copy);
      // info 文档频率必须与位图置位数一致，拦截磁盘损坏/篡改导致的错误收窄
      if (docFreqRaw[char] !== freq) {
        return false;
      }
      nextPostings.set(char, copy);
      nextDocFreq.set(char, freq);
    }
    for (const char of Object.keys(docFreqRaw)) {
      if (!nextPostings.has(char)) {
        return false;
      }
    }
    clearInternal();
    nextId = docCount;
    for (const [id, target] of nextPathById) {
      pathById.set(id, target);
    }
    for (const [target, id] of nextPathToId) {
      pathToId.set(target, id);
    }
    for (const [char, bits] of nextPostings) {
      postings.set(char, bits);
    }
    for (const [char, freq] of nextDocFreq) {
      docFreq.set(char, freq);
    }
    lastPaths = paths.slice();
    degradedFlag = false;
    return true;
  }

  return {
    sync,
    narrow,
    size: () => pathToId.size,
    degraded: () => degradedFlag,
    clear: () => {
      clearInternal();
      degradedFlag = false;
    },
    snapshot,
    restore,
  };
}
