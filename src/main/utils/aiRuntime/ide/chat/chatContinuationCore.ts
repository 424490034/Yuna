/**
 * chatContinuationCore — max_tokens 截断自动续写的纯函数部分。
 *
 * 主循环检测 finishReason==='length'（输出被 maxOutputTokens 截断）时，
 * 以「既有产出 + 继续指令」重建流续写。本模块提供：
 *  - 续写轮数上限常量
 *  - 续写消息构造（历史 + 截断产出作为 assistant + 继续指令 user）
 * 抽纯函数便于单测；重建流与事件消费在 ideChatService 主循环。
 */

import type { ModelMessage } from 'ai';

/** 续写轮数上限（单轮最多追加 3 次续写，防 Provider 异常时无限循环） */
export const IDE_CHAT_CONTINUATION_MAX = 3;

/** 续写继续指令（要求从截断处接着写、不重复已有内容；导出供 Service 层作目录 fallback） */
export const CONTINUATION_INSTRUCTION =
  '你上一次的输出因长度限制被截断。请从中断处直接继续输出剩余内容，不要重复任何已输出内容，不要重新开始，也不要附加解释。';

/**
 * 构造续写轮消息：发往模型的历史 + 已有产出（assistant）+ 继续指令（user）
 * @param messages 首轮发往模型的完整消息数组
 * @param continuationText 首轮已产出的文本（textAcc 累计）
 * @param instruction 继续指令文案（可选，默认内置文案；目录覆盖由 Service 层注入）
 */
export function buildContinuationMessages(
  messages: ModelMessage[],
  continuationText: string,
  instruction: string = CONTINUATION_INSTRUCTION,
): ModelMessage[] {
  return [
    ...messages,
    // info 已有产出作为 assistant 消息（截断正文，模型据此衔接）
    { role: 'assistant', content: continuationText },
    // info 继续指令作为 user 消息（触发模型从截断处续写）
    { role: 'user', content: instruction },
  ];
}
