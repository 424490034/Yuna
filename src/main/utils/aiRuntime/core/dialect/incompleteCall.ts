/**
 * 内联调用未闭合兜底：把解析失败或流末截断的调用收敛为带诊断哨兵的工具调用。
 *
 * 口径（参数解析失败诊断语义等价实现）：
 * - 解析失败/流末截断不丢调用，产出 `{ __parseError, __rawJson }` 哨兵；
 * - `__rawJson` 有界（512），避免畸形长参数撑大上下文；
 * - 交由派发面校验回灌错误结果，让模型自我纠正而非凭空重规划或停滞。
 */

/** 诊断中保留的原始参数文本上限（字符） */
export const INVALID_ARGUMENTS_RAW_LIMIT = 512;

/** 已截断后缀（幂等判定用） */
const TRUNCATED_SUFFIX = /… \[truncated \d+ chars\]$/;

/**
 * 截断原始参数文本到诊断上限
 *
 * @param raw 原始参数文本
 * @returns 有界文本（已截断的原样返回，保证幂等）
 */
export function boundRawToolArguments(raw: string): string {
  if (raw.length <= INVALID_ARGUMENTS_RAW_LIMIT) {
    return raw;
  }
  if (TRUNCATED_SUFFIX.exec(raw)?.index === INVALID_ARGUMENTS_RAW_LIMIT) {
    return raw;
  }
  return `${raw.slice(0, INVALID_ARGUMENTS_RAW_LIMIT)}… [truncated ${raw.length - INVALID_ARGUMENTS_RAW_LIMIT} chars]`;
}

/**
 * 构造解析失败哨兵参数
 *
 * @param raw 原始参数文本
 * @param error 解析错误
 * @returns 带 `__parseError` / `__rawJson` 的哨兵参数
 */
export function invalidToolCallArguments(
  raw: string,
  error: unknown,
): { __parseError: string; __rawJson: string } {
  return {
    __parseError: error instanceof Error ? error.message : String(error),
    __rawJson: boundRawToolArguments(raw),
  };
}
