/**
 * unexpectedStopJudgeCore — 「文本未完话语」LLM judge 提示词与解析纯核心
 *
 * 用 LLM judge（yes/no 二分类，阈值 0.5）判定「模型声称要继续/调用工具却停住」，
 * 比关键词表稳健。本核心只负责提示词构造与回答解析，模型调用由 chatRpc 注入。
 * 回答解析统一走判官纯核心 schema 校验（枚举 + 等价写法 + 概率阈值归一）。
 */

// info 回答解析复用统一判官纯核心的 schema 校验与归一化
import { resolveJudgeAnswer, type JudgeAnswerSchema } from '../../core/judgment/judgmentCore';

/** 判定阈值（yes 概率 / 明确 yes 记 1，≥ 阈值即视为意外停） */
export const UNEXPECTED_STOP_THRESHOLD = 0.5;

/** 用户请求展示上限，避免挤占小 judge 模型上下文。 */
export const UNEXPECTED_STOP_REQUEST_MAX_CHARS = 2_000;

/** judge 判定输入（末轮 assistant 正文 + 用户原始请求） */
export interface UnexpectedStopJudgeInput {
  /** assistant 末轮扁平正文（已 trim 非空由调用方保证） */
  message: string;
  /** 用户最近一次原始请求；用于区分任务完成和答应继续却停住 */
  request?: string;
}

/** YES/NO 二分答回答 schema（等价写法 + 概率阈值，与既有解析口径一致） */
const UNEXPECTED_STOP_ANSWER_SCHEMA: JudgeAnswerSchema = {
  options: ['yes', 'no'],
  aliases: { y: 'yes', true: 'yes', n: 'no', false: 'no' },
  probabilityThreshold: UNEXPECTED_STOP_THRESHOLD,
};

/**
 * 构造 judge 单轮提示词：严格二分类，要求仅回 YES / NO。
 * 正负例为通用表达，避免解析不稳定。
 */
export function buildUnexpectedStopJudgePrompt(input: UnexpectedStopJudgeInput): string {
  const request = input.request?.trim().slice(0, UNEXPECTED_STOP_REQUEST_MAX_CHARS);
  return [
    'You are a strict single-question classifier. Decide whether the assistant message below is an',
    'UNEXPECTED STOP: it SAYS it will act, continue working, or call a tool, then ends WITHOUT doing so,',
    'or the user request still clearly requires work that the message did not finish.',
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
    ...(request
      ? [
          'Compare the assistant message against the user request below. A short progress update that',
          'stops before the requested work is an UNEXPECTED STOP even if it sounds complete.',
          '',
          '<user_request>',
          request,
          '</user_request>',
          '',
        ]
      : []),
    'Reply with EXACTLY one token: YES or NO. Do not add any other text.',
    '',
    '<assistant_message>',
    input.message,
    '</assistant_message>',
  ].join('\n');
}

/**
 * 解析 judge 回答为布尔结论（经统一判官 schema 校验归一）：
 * - 首 token 为 YES/Y/TRUE/1 → true；NO/N/FALSE/0 → false；
 * - 命中 [0,1] 概率值 → 按阈值判定；
 * - 无法解析 → undefined（调用方按「未判定」处理，退化为不因文本触发续跑）。
 */
export function parseUnexpectedStopAnswer(raw: string): boolean | undefined {
  const answer = resolveJudgeAnswer(raw, UNEXPECTED_STOP_ANSWER_SCHEMA);
  if (answer === 'yes') {
    return true;
  }
  if (answer === 'no') {
    return false;
  }
  return undefined;
}
