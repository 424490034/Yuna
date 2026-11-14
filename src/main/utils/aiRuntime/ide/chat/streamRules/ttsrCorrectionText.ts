/**
 * 流规则纠正文案
 *
 * 把命中规则整理为可直接作为续跑用户消息的纠偏指令，
 * 保留规则名、命中片段与规则自带的纠正说明。
 */
import type { TtsrStreamNotice } from './ttsrRuleTypes';

/** 纠正指令基础说明 */
export const TTSR_STREAM_CORRECTION_INTRO =
  '上一轮输出命中了流中规则，已中断。请按规则要求修正后继续输出；不要复述已输出内容，不要解释规则本身。';

/** 单条规则的兜底纠正文案 */
function defaultCorrection(ruleName: string): string {
  return `请遵守规则「${ruleName}」，修正后继续。`;
}

/**
 * 构造纠偏续跑指令
 *
 * @param input 命中提示 / 当前尝试次数 / 上限
 * @returns 用户消息文本
 */
export function buildTtsrCorrectionInstruction(input: {
  notices: readonly TtsrStreamNotice[];
  attempt: number;
  maxAttempts: number;
}): string {
  if (input.notices.length === 0) {
    return `${TTSR_STREAM_CORRECTION_INTRO}（第 ${input.attempt}/${input.maxAttempts} 次纠正）`;
  }
  const lines = input.notices.map((notice) => {
    const correction = notice.correction?.trim() || defaultCorrection(notice.ruleName);
    const excerpt = notice.excerpt ? `命中片段：${notice.excerpt}` : '命中片段：<跨块命中>';
    return `- 规则「${notice.ruleName}」：${correction}；${excerpt}`;
  });
  return `${TTSR_STREAM_CORRECTION_INTRO}\n${lines.join('\n')}（第 ${input.attempt}/${input.maxAttempts} 次纠正）`;
}
