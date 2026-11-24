/**
 * workspaceSearchIndexCore — 文件名/路径搜索倒排候选索引（纯核心，无 IO）。
 *
 * 以「字符 → 文件位图」有界倒排索引先缩小候选：模糊搜索要求查询每个字符都出现在
 * 文件路径中，故字符位图交集必然覆盖全部真实命中；最终排序仍由 fuzzyFileSearchCore
 * 精确评分决定，语义不变。索引随最新清单差量同步（增/删修补位图），降级或查询
 * 无可索引字符时 narrow 返回 null 由调用方回退全量扫描；文件数/位图桶数均有上限。
 */

import type { PreparedQuery } from './fuzzyFileSearchCore';

/** 倒排索引默认文件数上限（与快速打开文件清单上限一致），超限即降级回退全量扫描 */
export const SEARCH_INDEX_MAX_FILES = 50000;

/** 参与倒排的字符集合（其余字符不做过滤，避免漏掉不常见字符命中的真实结果） */
const INDEXED_CHARS = new Set('abcdefghijklmnopqrstuvwxyz0123456789/._-'.split(''));

/** 索引工厂选项 */
export interface WorkspaceSearchIndexOptions {
  /** 文件数上限（缺省 SEARCH_INDEX_MAX_FILES；测试可注入较小值） */
  maxFiles?: number;
}

/** 倒排候选索引接口 */
export interface WorkspaceSearchIndex {
  /** 与最新工作区文件清单差量同步（保持内存有界，未变化不重建） */
  sync(paths: readonly string[]): void;
  /** 返回候选相对路径（顺序不保证），null 表示无法收窄需回退全量扫描 */
  narrow(query: PreparedQuery): string[] | null;
  /** 当前已索引文件数 */
  size(): number;
  /** 是否已降级（降级后 narrow 恒返回 null） */
  degraded(): boolean;
  /** 清空索引与降级标记 */
  clear(): void;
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

/**
 * 创建有界倒排候选索引。
 * @param options 文件数上限等选项
 */
export function createWorkspaceSearchIndex(options?: WorkspaceSearchIndexOptions): WorkspaceSearchIndex {
  const maxFiles = options?.maxFiles && options.maxFiles > 0 ? options.maxFiles : SEARCH_INDEX_MAX_FILES;
  // 位图字数：每个字符桶固定该长度，桶数受 INDEXED_CHARS 限制，内存上限由此保证
  const wordCount = Math.max(1, Math.ceil(maxFiles / 32));

  let nextId = 0;
  let removedCount = 0;
  let degradedFlag = false;
  const pathToId = new Map<string, number>();
  const pathById = new Map<number, string>();
  const postings = new Map<string, Uint32Array>();
  /** 重置全部索引状态（不影响降级标记） */
  function clearInternal(): void {
    nextId = 0;
    removedCount = 0;
    pathToId.clear();
    pathById.clear();
    postings.clear();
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

  /** 索引单个文件的全部可索引字符（同字符只记一次） */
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
      const wordIndex = id >>> 5;
      bucketFor(char)[wordIndex] |= 1 << (id & 31);
    }
  }

  /** 从位图中清除单个文件（按原路径重算字符后清位） */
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
    }
    pathToId.delete(target);
    pathById.delete(id);
    removedCount += 1;
  }

  /** 紧凑重建：按存活文件重排 id，回收删除产生的空洞 */
  function compact(): void {
    const live: string[] = [];
    for (const target of pathById.values()) {
      live.push(target);
    }
    clearInternal();
    for (const target of live) {
      addPath(target);
    }
  }

  /** 与最新清单差量同步 */
  function sync(paths: readonly string[]): void {
    if (paths.length > maxFiles) {
      clearInternal();
      degradedFlag = true;
      return;
    }
    // 文件数回落上限内时解除降级并重建
    if (degradedFlag) {
      clearInternal();
      degradedFlag = false;
    }
    const next = new Set(paths);
    for (const target of [...pathToId.keys()]) {
      if (!next.has(target)) {
        removePath(target);
      }
    }
    // 新增前若 id 空间不足（删除空洞过多）先紧凑，避免误降级
    let additions = 0;
    for (const target of next) {
      if (!pathToId.has(target)) {
        additions += 1;
      }
    }
    if (additions > 0 && nextId + additions > maxFiles) {
      compact();
    }
    for (const target of next) {
      if (!pathToId.has(target)) {
        addPath(target);
      }
    }
    // 删除过半且空洞达到阈值时紧凑，保持 id 空间与位图遍历有界
    const liveCount = pathToId.size;
    if (removedCount > 1024 && removedCount > liveCount) {
      compact();
    }
  }

  /** 查询收窄：所有可索引字符桶求交集，缺失桶直接判定无候选 */
  function narrow(query: PreparedQuery): string[] | null {
    if (degradedFlag) {
      return null;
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
      return null;
    }
    let result: Uint32Array | null = null;
    for (const char of required) {
      const bits = postings.get(char);
      if (!bits) {
        return [];
      }
      if (!result) {
        result = bits.slice();
      } else {
        for (let index = 0; index < result.length; index += 1) {
          result[index] &= bits[index];
        }
      }
    }
    if (!result) {
      return [];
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
    return out;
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
  };
}
