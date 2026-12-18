/**
 * transportRetryPolicyCore — 模型请求步级传输重试策略纯核心。
 *
 * 统一口径：
 * - 缺省最多重试 5 次（首次请求之外），首次退避 500ms、倍增、封顶 10s；
 * - 退避抖动在局部退避值上下 10% 对称分布式（避免并发请求同时重试形成尖峰）；
 * - 服务端提供 Retry-After 且不超过本地封顶时优先采用；超出本地封顶时拒绝本次重试。
 */

/** 缺省步级重试次数（不含首次请求） */
export const TRANSPORT_RETRY_MAX_RETRIES = 5;

/** 首次重试退避基数（毫秒） */
export const TRANSPORT_RETRY_INITIAL_DELAY_MS = 500;

/** 单次退避与 Retry-After 采纳上限（毫秒） */
export const TRANSPORT_RETRY_MAX_DELAY_MS = 10_000;

/** 退避对称抖动比例（±10%） */
export const TRANSPORT_RETRY_JITTER_RATIO = 0.1;

/**
 * 计算本地指数退避时长（毫秒）。
 * @param retry 第几次重试（1 起）
 * @param random 随机源（便于测试注入，缺省 Math.random）
 */
export function computeTransportRetryBackoffMs(
  retry: number,
  random: () => number = Math.random,
): number {
  const normalizedRetry = Number.isFinite(retry) && retry >= 1 ? Math.floor(retry) : 1;
  const exponent = Math.min(normalizedRetry - 1, 1024);
  const exponential = Math.min(
    TRANSPORT_RETRY_INITIAL_DELAY_MS * 2 ** exponent,
    TRANSPORT_RETRY_MAX_DELAY_MS,
  );
  const jitter = 1 - TRANSPORT_RETRY_JITTER_RATIO + 2 * TRANSPORT_RETRY_JITTER_RATIO * random();
  return Math.min(Math.round(exponential * jitter), TRANSPORT_RETRY_MAX_DELAY_MS);
}

/** 单次重试决策结果（服务端 Retry-After 超本地封顶时拒绝重试） */
export interface TransportRetryDecision {
  /** 是否允许继续重试 */
  retryable: boolean;
  /** 重试前等待毫秒数（拒绝重试时为 0） */
  delayMs: number;
}

/**
 * 解析一次重试的等待决策：服务端 Retry-After 不超本地封顶时优先采用；
 * 超过本地封顶时按 normal 模式拒绝本次重试（不回落本地退避）。
 * 缺省/非法 Retry-After 回落本地指数退避。
 * @param retry 第几次重试（1 起）
 * @param providerRetryAfterMs 响应头建议等待毫秒数（缺省/非法忽略）
 * @param random 随机源（便于测试注入）
 */
export function decideTransportRetryDelayMs(
  retry: number,
  providerRetryAfterMs?: number,
  random: () => number = Math.random,
): TransportRetryDecision {
  if (
    providerRetryAfterMs !== undefined &&
    Number.isFinite(providerRetryAfterMs) &&
    providerRetryAfterMs > 0
  ) {
    if (providerRetryAfterMs > TRANSPORT_RETRY_MAX_DELAY_MS) {
      return { retryable: false, delayMs: 0 };
    }
    return { retryable: true, delayMs: Math.ceil(providerRetryAfterMs) };
  }
  return { retryable: true, delayMs: computeTransportRetryBackoffMs(retry, random) };
}
