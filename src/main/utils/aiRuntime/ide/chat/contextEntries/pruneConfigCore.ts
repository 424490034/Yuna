/**
 * 裁剪配置与判定（缓存回看 / 空闲刷新 / 最小收益）
 *
 * 口径：
 * - 单次裁剪释放量低于 `MIN_PRUNE_TOKENS` 不值得改写（改写会破坏前缀缓存）；
 * - 热前缀候选只在「硬超窗 / 缓存已冷」时改写；缓存回看位置要为下一次请求预留；
 * - 线程空闲超过 `idleFlushMs` 时缓存已冷，可放开改写。
 */

/** 单条裁剪的最小收益（token） */
export const MIN_PRUNE_TOKENS = 50;

/** 被更新读取取代的工具结果通知 */
export const SUPERSEDED_NOTICE = '[Superseded by a newer read of this file]';

/** 无有效产出的工具结果通知 */
export const USELESS_NOTICE = '[Uneventful result elided]';

/** 为下一次请求输入预留的缓存回看位置 */
export const RESERVED_LOOKBACK_POSITIONS = 6;

/** 默认裁剪配置 */
export interface PruneConfig {
  /** 同一位置允许改写的缓存回看位置数 */
  cacheLookbackPositions?: number;
  /** 仅当尾部总量不超过该 token 时才立即裁剪 */
  suffixTokenLimit?: number;
  /** 最近消息至少该时长未活动才允许整段刷新（缓存已冷） */
  idleFlushMs?: number;
}

/** 默认裁剪配置值 */
export const DEFAULT_PRUNE_CONFIG: Required<PruneConfig> = {
  cacheLookbackPositions: 20,
  suffixTokenLimit: 8_000,
  idleFlushMs: 30 * 60_000,
};

/**
 * 解析实际生效的裁剪配置
 *
 * @param config 覆盖项
 * @returns 完整配置
 */
export function resolvePruneConfig(config?: PruneConfig): Required<PruneConfig> {
  return {
    cacheLookbackPositions: config?.cacheLookbackPositions ?? DEFAULT_PRUNE_CONFIG.cacheLookbackPositions,
    suffixTokenLimit: config?.suffixTokenLimit ?? DEFAULT_PRUNE_CONFIG.suffixTokenLimit,
    idleFlushMs: config?.idleFlushMs ?? DEFAULT_PRUNE_CONFIG.idleFlushMs,
  };
}

/**
 * 判定裁剪是否值得执行
 *
 * @param freedTokens 预计释放量
 * @returns 是否值得
 */
export function isPruneWorthwhile(freedTokens: number): boolean {
  return Number.isFinite(freedTokens) && freedTokens >= MIN_PRUNE_TOKENS;
}

/**
 * 判定是否允许改写热前缀
 *
 * @param input 判定输入
 * @returns 是否允许
 */
export function canRewriteWarmPrefix(input: {
  /** 是否硬超窗 */
  hardOverflow: boolean;
  /** 缓存是否已冷 */
  cacheCold: boolean;
}): boolean {
  return input.hardOverflow || input.cacheCold;
}

/**
 * 计算可安全改写的位置上限（尾部预算内 + 回看窗口内）
 *
 * @param totalPositions 总位置数
 * @param lookbackPositions 回看位置数
 * @returns 可改写的位置数（至少 0）
 */
export function rewriteablePositions(totalPositions: number, lookbackPositions: number): number {
  const reserved = Math.max(RESERVED_LOOKBACK_POSITIONS, lookbackPositions);
  return Math.max(0, totalPositions - reserved);
}

/**
 * 判定线程是否已空闲到可整段刷新
 *
 * @param input 判定输入
 * @returns 是否可刷新
 */
export function shouldFlushIdle(input: {
  /** 当前时间 */
  now: number;
  /** 最近活动时间 */
  lastActiveAt: number;
  /** 空闲阈值 */
  idleFlushMs?: number;
}): boolean {
  const threshold = input.idleFlushMs ?? DEFAULT_PRUNE_CONFIG.idleFlushMs;
  return input.now - input.lastActiveAt >= threshold;
}
