/**
 * unexpectedStopJudgeCore — 「文本未完话语」LLM judge 提示词与解析纯核心
 *
 * 用 LLM judge（yes/no 二分类，阈值 0.5）判定「模型声称要继续/调用工具却停住」，
 * 比关键词表稳健。本核心只负责提示词构造与回答解析，模型调用由 chatRpc 注入。
 * 零运行时依赖，供 judge 接线与单测共享。
 */

/** 判定阈值（yes 概率 / 明确 yes 记 1，≥ 阈值即视为意外停） */
export const UNEXPECTED_STOP_THRESHOLD = 0.5;

/** judge 判定输入（末轮 assistant 正文） */
export interface UnexpectedStopJudgeInput {
  /** assistant 末轮扁平正文（已 trim 非空由调用方保证） */
  message: string;
}

/**
 * 构造 judge 单轮提示词：严格二分类，要求仅回 YES / NO。
 * 正负例为通用表达，避免解析不稳定。
 */
export function buildUnexpectedStopJudgePrompt(input: UnexpectedStopJudgeInput): string {
  return [
    'You are a strict single-question classifier. Decide whether the assistant message below is an',
    'UNEXPECTED STOP: it SAYS it will act, continue working, or call a tool, then ends WITHOUT doing so.',
    '',
    'Answer YES for messages that promise action but stop, e.g.:',
    '- "I should do the same for the JS eval worker. Doing that now."',
    '- "Let me run the tests next."',
    '- "I will fix that now."',
    '- "Should I do that for you?"',
    '',
    'Answer NO for messages that end normally, e.g.:',
    '- "I have completed the task."',
    '- "Is there anything else I can help with?"',
    '- "The fix is done and tests pass."',
    '',
    'Reply with EXACTLY one token: YES or NO. Do not add any other text.',
    '',
    '<assistant_message>',
    input.message,
    '</assistant_message>',
  ].join('\n');
}

/**
 * 解析 judge 回答为布尔结论：
 * - 首 token 为 YES/Y/TRUE/1 → true；NO/N/FALSE/0 → false；
 * - 命中 [0,1] 概率值 → 按阈值判定；
 * - 无法解析 → undefined（调用方按「未判定」处理，退化为不因文本触发续跑）。
 */
export function parseUnexpectedStopAnswer(raw: string): boolean | undefined {
  const text = raw.trim().toLowerCase();
  if (!text) {
    return undefined;
  }
  // info 概率型回答优先（含小数点，须在按标点分词前处理，否则 "0.9" 会被拆成首 token "0"）
  const match = text.match(/\b(0?\.\d+|1\.0+|0|1)\b/);
  if (match) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 1) {
      return value >= UNEXPECTED_STOP_THRESHOLD;
    }
  }
  // info 单 token 回答：YES/NO 及其常见等价写法
  const first = text.split(/[\s,.;:!?]+/).filter(Boolean)[0] ?? '';
  if (first === 'yes' || first === 'y' || first === 'true') {
    return true;
  }
  if (first === 'no' || first === 'n' || first === 'false') {
    return false;
  }
  return undefined;
}
