/**
 * discardedAttemptCore — 安全重试中被丢弃尝试的计费纯核心。
 *
 * 口径：
 * - 失败尝试相对尝试基线的 usage 增量为该尝试实际产生、应计费/可观测的用量；
 * - 无任何 token 增量时省略（返回 null），不产生零值账单；
 * - 逐字段钳制为 0，避免时钟/并发导致的负值。
 */

import type { AccumulatedUsage } from './usageObserver';

/** 被丢弃尝试的计费快照 */
export interface DiscardedAttemptBilling {
  // info 尝试序号（从 0 起）
  attempt: number;
  // info 该尝试实际产生的用量增量
  usage: AccumulatedUsage;
}

/** 逐字段取正增量（当前 − 基线，钳制为 0） */
export function diffUsage(
  current: AccumulatedUsage,
  baseline: AccumulatedUsage,
): AccumulatedUsage {
  return {
    inputTokens: Math.max(0, current.inputTokens - baseline.inputTokens),
    outputTokens: Math.max(0, current.outputTokens - baseline.outputTokens),
    totalTokens: Math.max(0, current.totalTokens - baseline.totalTokens),
    cachedTokens: Math.max(0, current.cachedTokens - baseline.cachedTokens),
    cachedWriteTokens: Math.max(
      0,
      current.cachedWriteTokens - baseline.cachedWriteTokens,
    ),
    reasoningTokens: Math.max(
      0,
      current.reasoningTokens - baseline.reasoningTokens,
    ),
  };
}

/** 判断用量是否存在可计费的 token */
export function hasBillableUsage(
  usage: AccumulatedUsage | null | undefined,
): boolean {
  if (!usage) {
    return false;
  }
  return (
    usage.inputTokens > 0 ||
    usage.outputTokens > 0 ||
    usage.totalTokens > 0 ||
    usage.cachedTokens > 0 ||
    usage.cachedWriteTokens > 0 ||
    usage.reasoningTokens > 0
  );
}

/**
 * 解析被丢弃尝试的计费快照。
 *
 * @param input 当前快照、基线快照与尝试序号
 * @returns 计费快照；无 token 增量时返回 null（省略）
 */
export function resolveDiscardedAttemptBilling(input: {
  current: AccumulatedUsage;
  baseline: AccumulatedUsage;
  attempt: number;
}): DiscardedAttemptBilling | null {
  const usage = diffUsage(input.current, input.baseline);
  if (!hasBillableUsage(usage)) {
    return null;
  }
  return { attempt: input.attempt, usage };
}
