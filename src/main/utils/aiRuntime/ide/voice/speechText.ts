// info 朗读文本清洗：把 Markdown 回复还原为适合 TTS 的纯文本

/** HTML 注释 */
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g
/** 围栏代码块 */
const FENCED_CODE_RE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm
/** 未闭合围栏 */
const UNCLOSED_FENCE_RE = /^[ \t]*(?:`{3,}|~{3,})[^\n]*\n[\s\S]*$/m
/** 图片（保留 alt） */
const IMAGE_RE = /!\[([^\]]*)\]\([^)]*\)/g
/** 链接（保留文字） */
const LINK_RE = /\[([^\]]+)\]\([^)]*\)/g
/** 链接定义 */
const LINK_DEF_RE = /^[ \t]*\[[^\]]+\]:[^\n]*$/gm
/** 行内代码 */
const INLINE_CODE_RE = /`+([^`]*)`+/g
/** HTML 标签 */
const HTML_TAG_RE = /<\/?[a-zA-Z][^<>]*>/g
/** 自动链接 */
const AUTOLINK_RE = /<(?:https?:\/\/|mailto:)[^>\s]*>/gi
/** 裸 URL */
const BARE_URL_RE = /(?:https?:\/\/|www\.)[^\s<>()[\]]+/gi
/** 标题前缀 */
const HEADING_RE = /^[ \t]{0,3}#{1,6}[ \t]+/gm
/** 引用前缀 */
const QUOTE_RE = /^[ \t]{0,3}(?:>[ \t]?)+/gm
/** 列表前缀 */
const LIST_RE = /^[ \t]{0,3}(?:[-*+]|\d{1,3}[.)])[ \t]+/gm
/** 任务框 */
const TASK_BOX_RE = /\[[ xX]\][ \t]*/g
/** 分隔线 */
const HR_RE = /^[ \t]{0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/gm
/** 表格分隔行 */
const TABLE_SEPARATOR_RE = /^[ \t]*\|?[ \t]*:?-{1,}:?[ \t]*(?:\|[ \t]*:?-{1,}:?[ \t]*)+\|?[ \t]*$/gm
/** 粗体 */
const BOLD_RE = /(\*\*|__)(?=\S)([\s\S]*?\S)\1/g
/** 斜体 */
const ITALIC_RE = /(\*|_)(?=\S)([^*_\n]*?\S)\1/g
/** 删除线 */
const STRIKE_RE = /~~(?=\S)([\s\S]*?\S)~~/g
/** 残留标记 */
const LEFTOVER_MARKER_RE = /[*~]+/g
/** 零宽字符 */
const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g
/** emoji */
const EMOJI_RE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u20E3]/gu
/** HTML 实体 */
const ENTITY_MAP: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&#x27;': "'",
}
/** HTML 实体匹配 */
const ENTITY_RE = /&(?:nbsp|amp|lt|gt|quot|apos|#39|#x27);/gi
/** 重复标点 */
const REPEATED_PUNCT_RE = /([，。！？!?])\1+/gu

/**
 * 把 Markdown 转为朗读纯文本
 * @param markdown 原始回复
 * @returns 清洗后的文本
 */
export function toSpeechText(markdown: string): string {
  if (!markdown) return ''
  let text = markdown.replace(/\r\n?/g, '\n')
  text = text.replace(HTML_COMMENT_RE, ' ')
  text = text.replace(FENCED_CODE_RE, '\n')
  text = text.replace(UNCLOSED_FENCE_RE, '\n')
  text = text.replace(LINK_DEF_RE, '\n')
  text = text.replace(IMAGE_RE, '$1')
  text = text.replace(LINK_RE, '$1')
  text = text.replace(AUTOLINK_RE, ' ')
  text = text.replace(BARE_URL_RE, ' ')
  text = text.replace(INLINE_CODE_RE, '$1')
  text = text.replace(HTML_TAG_RE, ' ')
  text = text.replace(HEADING_RE, '')
  text = text.replace(QUOTE_RE, '')
  text = text.replace(LIST_RE, '')
  text = text.replace(TASK_BOX_RE, '')
  text = text.replace(HR_RE, ' ')
  text = text.replace(TABLE_SEPARATOR_RE, ' ')
  text = text.replace(BOLD_RE, '$2')
  text = text.replace(ITALIC_RE, '$2')
  text = text.replace(STRIKE_RE, '$1')
  text = text.replace(/\|/g, ' ')
  text = text.replace(LEFTOVER_MARKER_RE, '')
  text = text.replace(ENTITY_RE, (entity) => ENTITY_MAP[entity.toLowerCase()] ?? ' ')
  text = text.replace(EMOJI_RE, '')
  text = text.replace(ZERO_WIDTH_RE, '')
  text = text.replace(REPEATED_PUNCT_RE, '$1')
  return text.replace(/\s+/g, ' ').trim()
}
