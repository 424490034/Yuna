// info 会话问候语验证
// info 与 cherry-studio 的 src/shared/ai/conversationGreeting.ts 对齐
// info 验证并清理会话问候语，防止格式控制字符和表情符号等

const MAX_GREETING_LENGTH = 120;
const GREETING_CONTROL_PATTERN = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const GREETING_EMOJI_PATTERN = /[\p{Emoji_Presentation}\p{Extended_Pictographic}\u20e3\ufe0f]/u;
const GREETING_MARKUP_PATTERN = /[*_`#[\]<>]|^\s*(?:[-+>]|\d+[.)])\s/u;
const GREETING_QUOTATION_MARK_PATTERN = /["«»"''""「」『』]/u;
const GREETING_URL_PATTERN = /(?:https?:\/\/|www\.)/iu;
const GREETING_SENTENCE_PATTERN = /[.!?。！？؟।]+/gu;

// info 返回经过修剪的显示安全会话问候语或空字符串
// info 格式控制字符被拒绝，防止双向覆盖和不可见隔离符欺骗渲染标题
export function validateConversationGreeting(text?: string): string {
  const greeting = text?.trim() ?? '';
  if (!greeting || Array.from(greeting).length > MAX_GREETING_LENGTH) return '';
  if (
    GREETING_CONTROL_PATTERN.test(greeting) ||
    GREETING_EMOJI_PATTERN.test(greeting) ||
    GREETING_MARKUP_PATTERN.test(greeting) ||
    GREETING_QUOTATION_MARK_PATTERN.test(greeting) ||
    GREETING_URL_PATTERN.test(greeting)
  ) {
    return '';
  }
  if ((greeting.match(GREETING_SENTENCE_PATTERN) ?? []).length > 2) return '';
  return greeting;
}