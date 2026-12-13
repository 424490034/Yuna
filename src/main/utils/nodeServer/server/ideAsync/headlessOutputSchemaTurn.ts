/**
 * 无头 output-schema 回合决策（纯核心）。
 * 组合轮首约束注入、最终 yield 校验与提醒阶梯，供无头回合执行路径接线；无 schema 时零影响。
 */

import {
  buildOutputSchemaReminder,
  extractStructuredOutput,
  renderOutputSchemaInstruction,
  resetOutputSchemaReminder,
  type OutputSchemaMode,
} from './headlessOutputSchemaCore';

/** 严格模式最大校验次数：达到后不再重跑，接受当前文本（对应提醒阶梯上界 5） */
export const HEADLESS_OUTPUT_SCHEMA_MAX_ATTEMPTS = 5;

/** 回合 schema 策略快照 */
export interface HeadlessSchemaPolicy {
  /** 目标 JSON schema；缺省表示不启用结构化输出 */
  outputSchema?: Record<string, unknown>;
  /** 校验模式；缺省 strict */
  schemaMode?: OutputSchemaMode;
  /** 已累计的校验失败次数（递归重跑轮透传） */
  schemaAttempt?: number;
}

/** 轮首系统约束块（无 schema 返回 null） */
export function buildHeadlessSchemaInstruction(policy: HeadlessSchemaPolicy): string | null {
  if (!policy.outputSchema) {
    return null;
  }
  return renderOutputSchemaInstruction(policy.outputSchema, policy.schemaMode ?? 'strict');
}

/** 最终 yield 校验结论 */
export type HeadlessSchemaVerdict =
  | { kind: 'skip' }
  | { kind: 'accepted' }
  | { kind: 'retry'; attempt: number; reminder: string }
  | { kind: 'exhausted' };

/**
 * 判定最终文本是否需要按提醒阶梯重跑。
 * 宽松模式接受非 JSON 文本（回退普通文本）；严格模式在阶梯内返回提醒，超限返回 exhausted。
 * @param text 模型最终文本
 * @param policy 回合 schema 策略
 */
export function decideHeadlessSchemaFinal(
  text: string,
  policy: HeadlessSchemaPolicy,
): HeadlessSchemaVerdict {
  // 无 schema：完全不参与校验
  if (!policy.outputSchema) {
    return { kind: 'skip' };
  }
  // 可解析为 JSON 视为合规
  if (extractStructuredOutput(text).ok) {
    return { kind: 'accepted' };
  }
  // 宽松模式：无法满足 schema 时回退普通文本，不重跑
  if ((policy.schemaMode ?? 'strict') !== 'strict') {
    return { kind: 'accepted' };
  }
  // 严格模式：推进失败计数，未达上限返回下一档提醒
  const attempt = (policy.schemaAttempt ?? 0) + 1;
  if (attempt >= HEADLESS_OUTPUT_SCHEMA_MAX_ATTEMPTS) {
    return { kind: 'exhausted' };
  }
  const reminder = buildOutputSchemaReminder(attempt);
  if (!reminder) {
    return { kind: 'exhausted' };
  }
  return { kind: 'retry', attempt, reminder };
}

/** 回合结束重置提醒计数（新一轮从零开始） */
export function resetHeadlessSchemaTurn(): void {
  resetOutputSchemaReminder();
}
