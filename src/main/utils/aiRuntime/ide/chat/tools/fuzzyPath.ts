/**
 * fuzzyPath — 模糊文件路径查找
 * 对查询做归一化（小写、去空白与路径标点）后按子序列打分：
 * 文件名完全相等 > 前缀 > 包含 > 子序列，路径包含与路径子序列依次降权；目录加分。
 * 结果按分数降序、路径深度升序、路径升序排列；支持取消信号与超时。
 */

/** 默认返回条数上限 */
export const DEFAULT_FUZZY_FIND_MAX_RESULTS = 100;

/** 一个候选条目 */
export interface FuzzyPathEntry {
  /** 相对搜索根的路径（`/` 分隔） */
  path: string;
  /** 是否目录 */
  isDirectory: boolean;
}

/** 一条命中 */
export interface FuzzyPathMatch {
  path: string;
  isDirectory: boolean;
  score: number;
}

/** 查找结果 */
export interface FuzzyFindResult {
  /** 保留的命中（至多 maxResults） */
  matches: FuzzyPathMatch[];
  /** 命中的总数（可能超过 matches.length） */
  totalMatches: number;
}

/** 查找选项 */
export interface FuzzyFindOptions {
  query: string;
  maxResults?: number;
  /** 取消信号 */
  signal?: { readonly aborted: boolean };
  /** 超时毫秒 */
  timeoutMs?: number;
  /** 单调时钟（测试注入） */
  now?: () => number;
}

/** 取消/超时抛出 */
export class FuzzyFindCancelledError extends Error {
  constructor(message = 'fuzzy find cancelled') {
    super(message);
    this.name = 'FuzzyFindCancelledError';
  }
}

/** 归一化：小写并去掉空白与路径标点 */
export function normalizeFuzzy(value: string): string {
  return Array.from(value)
    .filter((ch) => !/\s/.test(ch) && !'/\\._-'.includes(ch))
    .map((ch) => ch.toLowerCase())
    .join('');
}

/** 子序列打分：全匹配才得分，间隔越多扣分越多（0 表示不匹配） */
export function fuzzySubsequenceScore(queryChars: readonly string[], target: string): number {
  if (queryChars.length === 0) {
    return 1;
  }
  let queryIndex = 0;
  let gaps = 0;
  let lastMatchIndex: number | null = null;
  const targetChars = Array.from(target);
  for (let i = 0; i < targetChars.length; i += 1) {
    if (queryIndex >= queryChars.length) {
      break;
    }
    if (targetChars[i] === queryChars[queryIndex]) {
      if (lastMatchIndex !== null && i > lastMatchIndex + 1) {
        gaps += 1;
      }
      lastMatchIndex = i;
      queryIndex += 1;
    }
  }
  if (queryIndex !== queryChars.length) {
    return 0;
  }
  return Math.max(1, 40 - gaps * 5);
}

/** 查询的归一化形态 */
export interface FuzzyQuery {
  lower: string;
  normalized: string;
  chars: string[];
  hasSlash: boolean;
}

/** 归一化查询 */
export function buildFuzzyQuery(query: string): FuzzyQuery {
  const lower = query.trim().toLowerCase();
  const normalized = normalizeFuzzy(lower);
  return { lower, normalized, chars: Array.from(normalized), hasSlash: lower.includes('/') };
}

/** 文件名 */
function baseName(path: string): string {
  const at = path.lastIndexOf('/');
  return at < 0 ? path : path.slice(at + 1);
}

/** 路径深度（尾斜杠忽略） */
export function pathDepth(path: string): number {
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path;
  return trimmed.split('/').length - 1;
}

/** 对单条路径打分 */
export function scoreFuzzyPath(path: string, isDirectory: boolean, query: FuzzyQuery): number {
  if (query.lower === '') {
    return isDirectory ? 11 : 1;
  }
  const fileName = baseName(path);
  const lowerFileName = fileName.toLowerCase();
  let score: number;
  if (lowerFileName === query.lower) {
    score = 120;
  } else if (lowerFileName.startsWith(query.lower)) {
    score = 100;
  } else if (lowerFileName.includes(query.lower)) {
    score = 80;
  } else if (!query.hasSlash) {
    const fuzzy = fuzzySubsequenceScore(query.chars, normalizeFuzzy(fileName));
    score = fuzzy > 0 ? 50 + fuzzy : 0;
  } else if (path.toLowerCase().includes(query.lower)) {
    score = 60;
  } else {
    const fileNameFuzzy = fuzzySubsequenceScore(query.chars, normalizeFuzzy(fileName));
    if (fileNameFuzzy > 0) {
      score = 50 + fileNameFuzzy;
    } else {
      const normalizedPath = normalizeFuzzy(path);
      const pathFuzzy =
        normalizedPath === query.normalized ? 40 : fuzzySubsequenceScore(query.chars, normalizedPath);
      score = pathFuzzy > 0 ? 30 + pathFuzzy : 0;
    }
  }
  if (isDirectory && score > 0) {
    score += 10;
  }
  return score;
}

/** 结果比较器：分数降序 → 深度升序 → 路径升序 */
function compareMatches(a: { score: number; depth: number; path: string }, b: typeof a): number {
  if (a.score !== b.score) {
    return b.score - a.score;
  }
  if (a.depth !== b.depth) {
    return a.depth - b.depth;
  }
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/** 有界保留器：只保留最优 K 条，同时精确计数全部命中 */
class TopMatches {
  private readonly retained: Array<{ score: number; depth: number; path: string; isDirectory: boolean }> = [];
  private total = 0;

  constructor(private readonly capacity: number) {}

  push(path: string, isDirectory: boolean, score: number): void {
    this.total += 1;
    if (this.capacity === 0) {
      return;
    }
    const entry = { score, depth: pathDepth(path), path, isDirectory };
    // info 与已保留的最差者比较，劣于则丢弃
    if (this.retained.length >= this.capacity) {
      const worst = this.retained[this.retained.length - 1];
      if (compareMatches(entry, worst) >= 0) {
        return;
      }
      this.retained.pop();
    }
    this.retained.push(entry);
    this.retained.sort(compareMatches);
  }

  get count(): number {
    return this.total;
  }

  list(): FuzzyPathMatch[] {
    return this.retained.map((entry) => ({
      path: entry.isDirectory ? `${entry.path}/` : entry.path,
      isDirectory: entry.isDirectory,
      score: entry.score,
    }));
  }
}

/**
 * 模糊查找：逐条打分、有界保留最优 K 条，并精确统计命中总数。
 * 每处理一条检查取消信号与超时；触发即抛 FuzzyFindCancelledError。
 */
export function fuzzyFindPaths(
  entries: readonly FuzzyPathEntry[],
  options: FuzzyFindOptions,
): FuzzyFindResult {
  const maxResults = Math.max(0, options.maxResults ?? DEFAULT_FUZZY_FIND_MAX_RESULTS);
  const query = buildFuzzyQuery(options.query);
  const now = options.now ?? (() => Date.now());
  const deadline = options.timeoutMs === undefined ? Number.POSITIVE_INFINITY : now() + options.timeoutMs;
  const top = new TopMatches(maxResults);
  for (const entry of entries) {
    if (options.signal?.aborted === true || now() > deadline) {
      throw new FuzzyFindCancelledError();
    }
    const score = scoreFuzzyPath(entry.path, entry.isDirectory, query);
    if (score > 0) {
      top.push(entry.path, entry.isDirectory, score);
    }
  }
  return { matches: top.list(), totalMatches: top.count };
}
