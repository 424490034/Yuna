/**
 * summaryRetryOwnershipCore — 摘要内层重试归属纯核心。
 *
 * 口径：摘要生成的内层重试只由「最后候选 + 最后方法」拥有，
 * 其它候选/方法把重试交给外层，避免内层一次 × 外层多次叠乘放大请求数与成本。
 */

/** 摘要内层重试缺省预算（一次 one-shot） */
export const SUMMARY_INNER_RETRY_MAX = 1;

/** 摘要重试归属输入 */
export interface SummaryRetryOwnershipInput {
  /** 是否为最后候选 */
  isLastCandidate: boolean;
  /** 是否为最后方法 */
  isLastMethod: boolean;
  /** 已消耗的内层重试次数 */
  attempt: number;
  /** 内层重试预算（缺省 SUMMARY_INNER_RETRY_MAX） */
  maxAttempts?: number;
}

/** 摘要重试归属结论 */
export interface SummaryRetryOwnershipDecision {
  /** 是否允许内层重试 */
  allowInnerRetry: boolean;
  /** 归属方：最后候选+方法 / 外层 / 预算耗尽 */
  owner: 'last-candidate-last-method' | 'outer-layer' | 'exhausted';
}

/**
 * 解析摘要内层重试归属。
 *
 * @param input 归属上下文
 */
export function resolveSummaryRetryOwnership(
  input: SummaryRetryOwnershipInput,
): SummaryRetryOwnershipDecision {
  const maxAttempts = input.maxAttempts ?? SUMMARY_INNER_RETRY_MAX;
  if (input.attempt >= maxAttempts) {
    return { allowInnerRetry: false, owner: 'exhausted' };
  }
  if (input.isLastCandidate && input.isLastMethod) {
    return { allowInnerRetry: true, owner: 'last-candidate-last-method' };
  }
  return { allowInnerRetry: false, owner: 'outer-layer' };
}
