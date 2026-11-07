/**
 * maxTokensContinuationCore — max_tokens 截断续写的轮次判据纯核心。
 *
 * 目标：只有上一轮产出可见文本或工具调用时，才允许再发起续写；
 * 仅思考/空轮继续续写会重复烧 token，直接停止。判据按「单轮」计算，
 * 不能用整轮累计文本，否则一次早期文本会让后续空轮持续被误判为可续写。
 */

/** 单轮产出观测 */
export interface MaxTokensRoundOutcome {
  /** 本轮是否产出可见文本 */
  visibleText: boolean;
  /** 本轮是否发生工具调用 */
  toolCalls: boolean;
}

/** 续写停止原因 */
export type MaxTokensStopReason = 'no-actionable-output';

/** 是否具备继续续写的可执行依据 */
export function hasActionableMaxTokensBasis(outcome: MaxTokensRoundOutcome): boolean {
  return outcome.visibleText || outcome.toolCalls;
}

/** 按单轮产出判定续写停止原因（无停止原因返回 undefined） */
export function resolveMaxTokensStopReason(
  outcome: MaxTokensRoundOutcome,
): MaxTokensStopReason | undefined {
  return hasActionableMaxTokensBasis(outcome) ? undefined : 'no-actionable-output';
}

/** 按单轮产出判定流停类型（有可执行产出=text，仅思考/空轮=thinking） */
export function classifyMaxTokensRoundKind(outcome: MaxTokensRoundOutcome): 'text' | 'thinking' {
  return hasActionableMaxTokensBasis(outcome) ? 'text' : 'thinking';
}
