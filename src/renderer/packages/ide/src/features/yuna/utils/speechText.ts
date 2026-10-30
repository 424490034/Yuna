/**
 * 朗读文本提取
 *
 * 目标：把助手回复的 Markdown 还原为适合语音朗读的纯文本。
 * 口径：
 * - 围栏代码块整体移除（朗读代码无意义）；
 * - 行内代码、链接、图片保留可读文字；
 * - 标题、引用、列表、分隔线、表格等结构符号移除；
 * - 合并多余空白与空行，保留换行分隔。
 */

/** 围栏代码块（含语言标识） */
const FENCED_CODE_RE = /```[\s\S]*?```/g;
/** 行内代码 */
const INLINE_CODE_RE = /`([^`]*)`/g;
/** 图片：保留 alt */
const IMAGE_RE = /!\[([^\]]*)\]\([^)]*\)/g;
/** 链接：保留文字 */
const LINK_RE = /\[([^\]]+)\]\([^)]*\)/g;
/** HTML 标签 */
const HTML_TAG_RE = /<\/?[a-zA-Z][^>]*>/g;
/** 标题符号 */
const HEADING_RE = /^\s{0,3}#{1,6}\s+/gm;
/** 引用符号 */
const QUOTE_RE = /^\s{0,3}>\s?/gm;
/** 有序/无序列表符号 */
const LIST_RE = /^\s{0,3}(?:[-*+]|\d+[.)])\s+/gm;
/** 分隔线 */
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/gm;
/** 加粗/斜体/删除线 */
const BOLD_RE = /(\*\*|__)(.*?)\1/g;
const ITALIC_RE = /(\*|_)(.*?)\1/g;
const STRIKE_RE = /~~(.*?)~~/g;

/**
 * 提取朗读用纯文本
 *
 * @param markdown 助手消息原始内容
 * @returns 去掉 Markdown 结构后的纯文本
 */
export function stripMarkdownForSpeech(markdown: string): string {
  if (!markdown) {
    return '';
  }
  let text = markdown.replace(FENCED_CODE_RE, ' ');
  text = text.replace(INLINE_CODE_RE, '$1');
  text = text.replace(IMAGE_RE, '$1');
  text = text.replace(LINK_RE, '$1');
  text = text.replace(HTML_TAG_RE, ' ');
  text = text.replace(HEADING_RE, '');
  text = text.replace(QUOTE_RE, '');
  text = text.replace(LIST_RE, '');
  text = text.replace(HR_RE, '');
  text = text.replace(BOLD_RE, '$2');
  text = text.replace(ITALIC_RE, '$2');
  text = text.replace(STRIKE_RE, '$1');
  text = text.replace(/\|/g, ' ');
  text = text.replace(/[ \t]+/g, ' ');
  text = text.replace(/[ \t]*\n[ \t]*/g, '\n');
  text = text.replace(/\n{2,}/g, '\n');
  return text.trim();
}
