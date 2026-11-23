/**
 * editStoreCore — 编辑会话的内容快照、seen-lines 溯源与 no-op 守卫
 * - 快照：按路径保留最近 N 个全文版本（LRU + 全局字节预算），登记时计算内容标签（4 位十六进制）；
 * - seen-lines 溯源：从 read/search 返回体反解「模型看过的行」，锚点越界即拒绝；
 * - no-op 守卫：同 (路径, payload) 连续 3 次无改写时升级提示，阻止无效循环。
 */

/** 保留路径数上限 */
export const DEFAULT_MAX_PATHS = 256;
/** 每路径保留版本数上限 */
export const DEFAULT_MAX_VERSIONS_PER_PATH = 4;
/** 全局保留字节预算 */
export const DEFAULT_MAX_TOTAL_BYTES = 64 * 1024 * 1024;
/** 超过此大小的文件不做磁盘快照 */
export const MAX_SNAPSHOT_FILE_BYTES = 4 * 1024 * 1024;
/** 同 payload 连续 no-op 升级阈值 */
export const NOOP_HARD_LIMIT = 3;

/** seen-lines 行首前缀正则（`1:` / `*20-30:` / ` 7:` 形态；行号可带前导空格补齐） */
const SEEN_LINE_PREFIX_RE = /^\s*[* ]?(\d+)(?:-(\d+))?:/;

/** FNV-1a 32 位哈希（内容标签口径；非密码学用途） */
export function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** FNV-1a 64 位（以 16 位十六进制串表示；用于 payload 身份比对） */
export function fnv1a64Hex(text: string): string {
  let high = 0xcbf29ce4;
  let low = 0x84222325;
  for (let i = 0; i < text.length; i += 1) {
    low ^= text.charCodeAt(i);
    // info 64 位乘法（FNV prime 0x100000001b3）拆分高低位
    const lowProduct = Math.imul(low, 0x1b3) >>> 0;
    high = (Math.imul(high, 0x1b3) + Math.imul(low, 0x100) + (lowProduct >>> 0)) >>> 0;
    low = lowProduct;
  }
  return `${high.toString(16).padStart(8, '0')}${low.toString(16).padStart(8, '0')}`;
}

/** 逐行剥离尾部空格/制表符/CR 后的文本（内容标签口径） */
export function normalizeForHash(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\r]+$/, ''))
    .join('\n');
}

/** 计算 4 位十六进制内容标签（大写） */
export function fileHash(text: string): string {
  return (fnv1a32(normalizeForHash(text)) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

/** 计算 payload 身份哈希（用于 no-op 判定） */
export function payloadHash(text: string): string {
  return fnv1a64Hex(text);
}

/** 从 read/search 返回体（hashline 形态）反解模型显示过的边界行号 */
export function seenLinesFromBody(body: string): number[] {
  const seen: number[] = [];
  for (const row of body.split('\n')) {
    const captures = SEEN_LINE_PREFIX_RE.exec(row);
    if (!captures) {
      continue;
    }
    const start = Number.parseInt(captures[1], 10);
    if (Number.isFinite(start)) {
      seen.push(start);
    }
    if (captures[2] !== undefined) {
      const end = Number.parseInt(captures[2], 10);
      if (Number.isFinite(end)) {
        seen.push(end);
      }
    }
  }
  return seen;
}

/** 锚点是否落在模型显示过的行集合内（含区间端点） */
export function isAnchorSeen(seenLines: ReadonlySet<number>, anchor: number): boolean {
  return seenLines.has(anchor);
}

/** 越界锚点检查（fileLines 为当前全文行） */
export function anchorWithinFile(line: number, totalLines: number): boolean {
  return Number.isInteger(line) && line >= 1 && line <= totalLines;
}

/** 一个已保留的全文版本 */
export interface EditSnapshot {
  path: string;
  text: string;
  /** 4 位十六进制内容标签 */
  hash: string;
  /** 已显示过的行号集合（union） */
  seenLines: Set<number>;
}

/** no-op 计数结果 */
export interface NoopOutcome {
  /** 连续 no-op 次数 */
  count: number;
  /** 是否达到升级阈值 */
  escalate: boolean;
}

/** 快照存储的保留上限 */
export interface EditStoreLimits {
  maxPaths: number;
  maxVersionsPerPath: number;
  maxTotalBytes: number;
}

/** 生产默认上限 */
export const DEFAULT_EDIT_STORE_LIMITS: EditStoreLimits = {
  maxPaths: DEFAULT_MAX_PATHS,
  maxVersionsPerPath: DEFAULT_MAX_VERSIONS_PER_PATH,
  maxTotalBytes: DEFAULT_MAX_TOTAL_BYTES,
};

/** 内部：每路径的版本历史 */
interface PathHistory {
  versions: EditSnapshot[];
  touched: number;
}

/**
 * 编辑会话快照存储（纯内存；LRU 按 touched 时钟淘汰，受路径数与字节预算双重约束）
 */
export class EditStore {
  private readonly histories = new Map<string, PathHistory>();
  private readonly noopCounters = new Map<string, { payload: string; count: number }>();
  private readonly limits: EditStoreLimits;
  private clock = 0;

  constructor(limits: Partial<EditStoreLimits> = {}) {
    this.limits = { ...DEFAULT_EDIT_STORE_LIMITS, ...limits };
  }

  /** 登记文本并返回内容标签；同路径已存在的相同版本仅刷新 seen-lines 与最近使用 */
  record(path: string, text: string, seenLines?: readonly number[]): string {
    this.clock += 1;
    const history = this.histories.get(path) ?? { versions: [], touched: this.clock };
    history.touched = this.clock;
    // info 复用最近已读 buffer：同一字符串引用/内容命中时直接沿用旧标签，跳过全文归一化哈希
    const head = history.versions[0];
    if (head !== undefined && head.text === text) {
      mergeSeen(head.seenLines, seenLines);
      this.histories.set(path, history);
      this.evict();
      return head.hash;
    }
    const hash = fileHash(text);
    const existing = history.versions.find((version) => version.hash === hash && version.text === text);
    if (existing) {
      mergeSeen(existing.seenLines, seenLines);
      history.versions = [existing, ...history.versions.filter((version) => version !== existing)];
    } else if (this.limits.maxVersionsPerPath > 0) {
      const snapshot: EditSnapshot = {
        path,
        text,
        hash,
        seenLines: new Set(seenLines ?? []),
      };
      history.versions = [snapshot, ...history.versions].slice(0, this.limits.maxVersionsPerPath);
    }
    this.histories.set(path, history);
    this.evict();
    return hash;
  }

  /** 把显示过的行并入匹配标签的最近版本 */
  recordSeenLines(path: string, hash: string, lines: readonly number[]): void {
    const history = this.histories.get(path);
    if (!history) {
      return;
    }
    this.clock += 1;
    history.touched = this.clock;
    const version = history.versions.find((item) => item.hash === hash);
    if (version) {
      mergeSeen(version.seenLines, lines);
      this.evict();
    }
  }

  /** 返回某路径最近版本（不存在返回 null） */
  head(path: string): EditSnapshot | null {
    const history = this.histories.get(path);
    if (!history) {
      return null;
    }
    this.clock += 1;
    history.touched = this.clock;
    return cloneSnapshot(history.versions[0]) ?? null;
  }

  /** 返回某路径最近版本的内容标签 */
  headHash(path: string): string | null {
    return this.head(path)?.hash ?? null;
  }

  /** 返回某路径的全部保留版本（新→旧） */
  versions(path: string): EditSnapshot[] {
    const history = this.histories.get(path);
    if (!history) {
      return [];
    }
    this.clock += 1;
    history.touched = this.clock;
    return history.versions.map((version) => cloneSnapshot(version)).filter(isSnapshot);
  }

  /** 释放某路径的全部版本 */
  invalidate(path: string): void {
    this.histories.delete(path);
  }

  /** 清空全部状态 */
  clear(): void {
    this.histories.clear();
    this.noopCounters.clear();
    this.clock = 0;
  }

  /**
   * 记录一次 edit 的 payload 身份并返回连续 no-op 次数。
   * 同 payload 连续命中达到阈值即升级（escalate=true），payload 变化即重置。
   */
  recordNoop(path: string, payload: string): NoopOutcome {
    const current = this.noopCounters.get(path);
    const count = current && current.payload === payload ? current.count + 1 : 1;
    this.noopCounters.set(path, { payload, count });
    return { count, escalate: count >= NOOP_HARD_LIMIT };
  }

  /** 重置某路径的 no-op 计数（编辑生效后调用） */
  resetNoop(path: string): void {
    this.noopCounters.delete(path);
  }

  /** 当前保留的路径数（诊断用） */
  get size(): number {
    return this.histories.size;
  }

  /** LRU + 字节预算淘汰 */
  private evict(): void {
    while (this.histories.size > this.limits.maxPaths) {
      const oldest = [...this.histories.entries()].sort((a, b) => a[1].touched - b[1].touched)[0];
      if (!oldest) {
        break;
      }
      this.histories.delete(oldest[0]);
    }
    while (this.retainedBytes() > this.limits.maxTotalBytes) {
      const oldest = [...this.histories.entries()].sort((a, b) => a[1].touched - b[1].touched)[0];
      if (!oldest) {
        break;
      }
      // info 先丢最旧路径的最旧版本，路径空则删路径
      const history = oldest[1];
      if (history.versions.length > 1) {
        history.versions.pop();
      } else {
        this.histories.delete(oldest[0]);
      }
    }
  }

  /** 估算保留字节 */
  private retainedBytes(): number {
    let bytes = 0;
    for (const [path, history] of this.histories) {
      bytes += path.length;
      for (const version of history.versions) {
        bytes += version.text.length + version.seenLines.size * 4 + 16;
      }
    }
    return bytes;
  }
}

/** 合并 seen-lines（union） */
function mergeSeen(target: Set<number>, lines: readonly number[] | undefined): void {
  if (!lines) {
    return;
  }
  for (const line of lines) {
    target.add(line);
  }
}

/** 克隆快照（seen-lines 复制，防外部改内部集合） */
function cloneSnapshot(snapshot: EditSnapshot | undefined): EditSnapshot | undefined {
  if (!snapshot) {
    return undefined;
  }
  return { ...snapshot, seenLines: new Set(snapshot.seenLines) };
}

/** 类型收窄：过滤 undefined 快照 */
function isSnapshot(snapshot: EditSnapshot | undefined): snapshot is EditSnapshot {
  return snapshot !== undefined;
}
