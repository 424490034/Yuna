/**
 * subagentStatusCore — 子代理轻量完成契约纯核心
 *
 * 子代理系统提示要求末行输出 `[status: done|partial|blocked]`；主进程解析为结构化态，
 * 在把子代理结果回灌主模型时前置一行机器可读状态，供主模型判断是否需要 resume/续推。
 * 不改变子代理文本输出契约（仅追加/解析约定行），零运行时依赖。
 */

/** 子代理完成状态（轻量三态） */
export type SubagentResultStatus = 'done' | 'partial' | 'blocked';

/** 子代理系统提示追加的完成契约指令（中英并列，模型可依语言遵循） */
export const SUBAGENT_STATUS_INSTRUCTION =
  '收尾约定：在最终回复的最后一行输出完成状态标记，格式严格为 ' +
  '`[status: done]`（已完成）/`[status: partial]`（部分完成，仍有未做项）/`[status: blocked]`（受阻，需外部介入）。' +
  '该行仅此三选一，不要附加其他内容。';

/** 末行状态标记匹配（容忍空白与大小写） */
const STATUS_LINE_RE = /\[\s*status\s*:\s*(done|partial|blocked)\s*\]/i;

/**
 * 解析子代理输出中的完成状态标记（取最后一次出现；无则 undefined）。
 */
export function parseSubagentStatus(text: string): SubagentResultStatus | undefined {
  if (!text) {
    return undefined;
  }
  const matches = text.match(new RegExp(STATUS_LINE_RE.source, 'gi'));
  if (!matches || matches.length === 0) {
    return undefined;
  }
  const last = matches[matches.length - 1];
  const inner = STATUS_LINE_RE.exec(last);
  return (inner?.[1]?.toLowerCase() as SubagentResultStatus | undefined) ?? undefined;
}

/**
 * 把子代理结果整理为回灌主模型的文本：
 * - 解析到状态标记 → 前置一行 `[subagent status: X]`（机器可读），原文保留；
 * - 未解析到 → 原样返回（不伪造状态）。
 */
export function formatSubagentResultForModel(text: string): string {
  const status = parseSubagentStatus(text);
  if (!status) {
    return text;
  }
  return `[subagent status: ${status}]\n${text}`;
}
