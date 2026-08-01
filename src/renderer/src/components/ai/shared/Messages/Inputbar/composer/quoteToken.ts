// info 引用文本格式化
function formatQuotedText(text: string): string {
  return '<blockquote>\n\n' + text + '\n</blockquote>\n';
}

// info 引用 Tooltip 内容容器 class
export const QUOTE_TOOLTIP_CONTENT_CLASS_NAME = 'max-w-[min(32rem,calc(100vw-2rem))]';

// info 引用 Tooltip 正文 class
export const QUOTE_TOOLTIP_BODY_CLASS_NAME =
  'whitespace-pre-wrap text-left overflow-hidden [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:4]';

// info blockquote 尾部换行匹配模式
const BLOCKQUOTE_TRAILING_NEWLINE_PATTERN = /(<\/blockquote>)\n$/;

// info blockquote 整体匹配模式
const BLOCKQUOTE_PROMPT_PATTERN = /^<blockquote>\n\n([\s\S]*)\n<\/blockquote>$/;

// info 格式化引用 Tooltip 显示内容
export function formatQuoteTooltipContent(content: string | null | undefined): string | undefined {
  return content || undefined;
}

// info 获取引用 Tooltip 内容（优先使用 description，其次 promptText）
export function getQuoteTooltipContent(
  description: string | null | undefined,
  promptText: string | null | undefined,
): string | undefined {
  const content = description || promptText;
  if (!content) return undefined;

  return formatQuoteTooltipContent(content.replace(BLOCKQUOTE_PROMPT_PATTERN, '$1'));
}

// info 规范化引用 Token 的 promptText（移除尾部换行）
export function normalizeQuoteTokenPromptText(content: string): string {
  return content.replace(BLOCKQUOTE_TRAILING_NEWLINE_PATTERN, '$1');
}

// info 格式化引用 Token 的 promptText（包裹 blockquote 标签）
export function formatQuoteTokenPromptText(content: string): string {
  return normalizeQuoteTokenPromptText(formatQuotedText(content));
}