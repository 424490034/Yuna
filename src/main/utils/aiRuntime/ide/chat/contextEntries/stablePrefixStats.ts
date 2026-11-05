/**
 * stablePrefixStats — 稳定前缀缓存计数（零 IO，仅供耗时/缓存观测）
 *
 * 口径：命中=同一作用域前缀与压缩产物均复用；未命中按原因分桶；
 * 失效/淘汰分别计数。计数器为进程级，读取返回副本。
 */

/** 稳定前缀缓存计数快照 */
export interface StablePrefixStats {
  /** 命中次数 */
  hit: number;
  /** 未命中次数 */
  miss: number;
  /** 容量淘汰次数 */
  evict: number;
  /** 显式失效次数 */
  invalidate: number;
  /** 跳过次数 */
  skip: number;
  /** 未命中原因分桶 */
  byReason: Record<string, number>;
}

/** 模块级计数 */
let stats: StablePrefixStats = {
  hit: 0,
  miss: 0,
  evict: 0,
  invalidate: 0,
  skip: 0,
  byReason: {},
};

/** 记录命中 */
export function recordStablePrefixHit(): void {
  stats.hit += 1;
}

/** 记录未命中（按原因分桶） */
export function recordStablePrefixMiss(reason: string): void {
  stats.miss += 1;
  stats.byReason[reason] = (stats.byReason[reason] ?? 0) + 1;
}

/** 记录容量淘汰 */
export function recordStablePrefixEvict(): void {
  stats.evict += 1;
}

/** 记录显式失效 */
export function recordStablePrefixInvalidate(): void {
  stats.invalidate += 1;
}

/** 记录跳过 */
export function recordStablePrefixSkip(): void {
  stats.skip += 1;
}

/** 读取计数快照（副本） */
export function readStablePrefixStats(): StablePrefixStats {
  return { ...stats, byReason: { ...stats.byReason } };
}

/** 重置计数（仅测试使用） */
export function resetStablePrefixStats(): void {
  stats = { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0, byReason: {} };
}
