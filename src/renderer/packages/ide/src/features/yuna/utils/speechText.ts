/**
 * 朗读文本清洗与分段
 *
 * 目标：把助手回复的 Markdown 还原为适合语音朗读的纯文本，并按句子切分，
 * 保证送入 TTS 的每一段都足够短、且不含标记符号。
 */

/** 单个朗读分段的最大字符数 */
export const SPEECH_SEGMENT_MAX = 200;

/** HTML 注释 */
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
/** 围栏代码块（``` 或 ~~~，含语言标识与内容） */
const FENCED_CODE_RE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;
/** 未闭合围栏代码块：从围栏行到文本结尾全部丢弃 */
const UNCLOSED_FENCE_RE = /^[ \t]*(?:`{3,}|~{3,})[^\n]*\n[\s\S]*$/m;
/** 图片：保留 alt 文本 */
const IMAGE_RE = /!\[([^\]]*)\]\([^)]*\)/g;
/** 链接：保留链接文字 */
const LINK_RE = /\[([^\]]+)\]\([^)]*\)/g;
/** 引用式链接定义行 */
const LINK_DEF_RE = /^[ \t]*\[[^\]]+\]:[^\n]*$/gm;
/** 行内代码：去掉反引号保留内容 */
const INLINE_CODE_RE = /`+([^`]*)`+/g;
/** HTML 标签 */
const HTML_TAG_RE = /<\/?[a-zA-Z][^<>]*>/g;
/** 尖括号自动链接 */
const AUTOLINK_RE = /<(?:https?:\/\/|mailto:)[^>\s]*>/gi;
/** 裸 URL（http/https/www） */
const BARE_URL_RE = /(?:https?:\/\/|www\.)[^\s<>()[\]]+/gi;
/** 标题前缀 */
const HEADING_RE = /^[ \t]{0,3}#{1,6}[ \t]+/gm;
/** 引用前缀 */
const QUOTE_RE = /^[ \t]{0,3}(?:>[ \t]?)+/gm;
/** 有序/无序列表前缀 */
const LIST_RE = /^[ \t]{0,3}(?:[-*+]|\d{1,3}[.)])[ \t]+/gm;
/** 任务列表勾选框 */
const TASK_BOX_RE = /\[[ xX]\][ \t]*/g;
/** 分隔线与 setext 下划线 */
const HR_RE = /^[ \t]{0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/gm;
/** 表格分隔行（如 | --- | :---: |） */
const TABLE_SEPARATOR_RE = /^[ \t]*\|?[ \t]*:?-{1,}:?[ \t]*(?:\|[ \t]*:?-{1,}:?[ \t]*)+\|?[ \t]*$/gm;
/** 加粗标记 */
const BOLD_RE = /(\*\*|__)(?=\S)([\s\S]*?\S)\1/g;
/** 斜体标记 */
const ITALIC_RE = /(\*|_)(?=\S)([^*_\n]*?\S)\1/g;
/** 删除线标记 */
const STRIKE_RE = /~~(?=\S)([\s\S]*?\S)~~/g;
/** 残留的星号与波浪号记号 */
const LEFTOVER_STAR_RE = /[*~]+/g;
/** 残留的词边界下划线记号（避免误伤 snake_case） */
const LEFTOVER_UNDERSCORE_RE = /(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu;
/** 常见 HTML 实体 */
const ENTITY_MAP: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&#x27;': "'",
};
/** HTML 实体匹配 */
const ENTITY_RE = /&(?:nbsp|amp|lt|gt|quot|apos|#39|#x27);/gi;
/** emoji 与肤色修饰、变体选择符 */
const EMOJI_RE = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u20E3]/gu;
/** 零宽字符与方向控制符 */
const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
/** 连续重复的句末标点（如「！！」） */
const REPEATED_PUNCT_RE = /([。！？!?])\1+/gu;
/** 连续空白（含换行） */
const WHITESPACE_RE = /\s+/g;
/** 可断句的句末标点 */
const SENTENCE_SPLIT_RE = /(?<=[。！？!?.])/u;

/**
 * 清理残留的 Markdown 记号
 *
 * @param text 已处理成对符号的文本
 * @returns 去掉孤立星号、波浪号与边界下划线的文本
 */
function stripLeftoverMarkers(text: string): string {
  return text.replace(LEFTOVER_STAR_RE, '').replace(LEFTOVER_UNDERSCORE_RE, '');
}

/**
 * 解码常见 HTML 实体
 *
 * @param text 含实体的文本
 * @returns 解码后的文本
 */
function decodeEntities(text: string): string {
  return text.replace(ENTITY_RE, (entity) => ENTITY_MAP[entity.toLowerCase()] ?? ' ');
}

/**
 * 把一段 Markdown 还原为朗读用纯文本
 *
 * @param markdown 助手消息原始内容
 * @returns 归一空白、去掉结构符号后的纯文本（句末标点保留）
 */
export function toSpeechText(markdown: string): string {
  if (!markdown) {
    return '';
  }
  let text = markdown.replace(/\r\n?/g, '\n');
  text = text.replace(HTML_COMMENT_RE, ' ');
  text = text.replace(FENCED_CODE_RE, '\n');
  text = text.replace(UNCLOSED_FENCE_RE, '\n');
  text = text.replace(LINK_DEF_RE, '\n');
  text = text.replace(IMAGE_RE, '$1');
  text = text.replace(LINK_RE, '$1');
  text = text.replace(AUTOLINK_RE, ' ');
  text = text.replace(BARE_URL_RE, ' ');
  text = text.replace(INLINE_CODE_RE, '$1');
  text = text.replace(HTML_TAG_RE, ' ');
  text = text.replace(HEADING_RE, '');
  text = text.replace(QUOTE_RE, '');
  text = text.replace(LIST_RE, '');
  text = text.replace(TASK_BOX_RE, '');
  text = text.replace(HR_RE, ' ');
  text = text.replace(TABLE_SEPARATOR_RE, ' ');
  text = text.replace(BOLD_RE, '$2');
  text = text.replace(ITALIC_RE, '$2');
  text = text.replace(STRIKE_RE, '$1');
  text = text.replace(/\|/g, ' ');
  text = stripLeftoverMarkers(text);
  text = decodeEntities(text);
  text = text.replace(EMOJI_RE, '');
  text = text.replace(ZERO_WIDTH_RE, '');
  text = text.replace(REPEATED_PUNCT_RE, '$1');
  return text.replace(WHITESPACE_RE, ' ').trim();
}

/**
 * 按句末标点切分单句集合
 *
 * @param line 已归一空白的单行文本
 * @returns 保留标点的句子数组
 */
function splitSentences(line: string): string[] {
  return line
    .split(SENTENCE_SPLIT_RE)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * 把超长句子切成不超过上限的片段
 *
 * @param sentence 单句文本
 * @returns 不超过 {@link SPEECH_SEGMENT_MAX} 的片段数组
 */
function chunkSentence(sentence: string): string[] {
  if (sentence.length <= SPEECH_SEGMENT_MAX) {
    return [sentence];
  }
  const chunks: string[] = [];
  let rest = sentence;
  while (rest.length > SPEECH_SEGMENT_MAX) {
    const window = rest.slice(0, SPEECH_SEGMENT_MAX);
    const breakIndex = Math.max(
      window.lastIndexOf(' '),
      window.lastIndexOf('，'),
      window.lastIndexOf(','),
    );
    const cut = breakIndex > SPEECH_SEGMENT_MAX / 2 ? breakIndex + 1 : SPEECH_SEGMENT_MAX;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) {
    chunks.push(rest);
  }
  return chunks.filter((chunk) => chunk.length > 0);
}

/**
 * 把朗读文本切分为分段数组
 *
 * @param text 朗读文本（可含换行）
 * @returns 每段不超过 {@link SPEECH_SEGMENT_MAX} 的句子片段
 */
export function splitSpeechSegments(text: string): string[] {
  const source = text.replace(/\r\n?/g, '\n').trim();
  if (!source) {
    return [];
  }
  const segments: string[] = [];
  for (const line of source.split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    for (const sentence of splitSentences(trimmed)) {
      segments.push(...chunkSentence(sentence));
    }
  }
  return segments;
}
