/**
 * 流式朗读切分内核（纯函数与常量）
 *
 * 口径：
 * - 提供块级前缀判定、朗读归一化与边界查找；
 * - 不持有状态，便于逐段流式调用与单测覆盖。
 */

/** 首段允许的句末最小长度 */
export const FIRST_SENTENCE_MIN = 12;
/** 首段从句边界切出的最小缓冲长度 */
export const FIRST_CLAUSE_MIN = 40;
/** 首段强制切分的最大长度 */
export const FIRST_FORCED_MAX = 140;
/** 起播后片段的最小长度（合并过短句） */
export const MIN_SEGMENT = 24;
/** 长句软切长度（保持播放链路持续有片段） */
export const SOFT_CLAUSE_LEN = 160;
/** 单片段硬上限（本地合成约 510 音素截断，留出余量） */
export const MAX_SEGMENT = 280;
/** 文本缓冲硬上限（超出即强制切分，控制内存） */
export const MAX_BUFFER_CHARS = 8000;

/** 句末标点（中英文） */
const SENTENCE_BOUNDARY_RE = /[.!?…。！？]+[)\]"'»”’]*/g;
/** 从句标点（中英文） */
const CLAUSE_BOUNDARY_RE = /[,;:—–，；：、]\s*/g;
/** 不视为句末的缩写 */
const ABBREVIATION_RE = /(?:^|\s)(?:e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|St|No)\.$/i;
/** 行首仍可能继续增长的标记 */
const UNDECIDED_PREFIX_RE = /^(?:#{1,6}|[-*+]|-{2,}|_{2,}|\d{1,3}|\d{1,3}[.)]|>+|`{1,2}|~{1,2})$/;
/** 水平分隔线 */
export const HR_LINE_RE = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;

/** 图片（保留替代文字） */
const IMAGE_RE = /!\[([^\]]*)\]\([^()]*\)/g;
/** 链接（保留文字） */
const LINK_RE = /\[([^\]]+)\]\([^()]*\)/g;
/** 自动链接 */
const AUTOLINK_RE = /<(https?:\/\/[^\s>]+)>/g;
/** 裸网址 */
const BARE_URL_RE = /\bhttps?:\/\/[^\s<>()"'\]]+|\bwww\.[\w-]+(?:\.[\w-]+)+[^\s<>()"'\]]*/g;
/** 行内代码 */
const INLINE_CODE_RE = /`{1,2}([^`]+)`{1,2}/g;
/** 粗体与删除线标记 */
const BOLD_STRIKE_RE = /\*\*|__|~~/g;
/** 星号斜体标记 */
const EMPHASIS_ASTERISK_RE = /\*(?=\S)|(?<=\S)\*/g;
/** 下划线斜体标记 */
const EMPHASIS_UNDERSCORE_RE = /(^|\s)_+|_+(?=\s|$)/g;
/** HTML 标签 */
const HTML_TAG_RE = /<\/?[a-zA-Z][^<>]*>/g;
/** 行内分隔线 */
const HR_INLINE_RE = /(^|\s)[-*_]{3,}(?=\s|$)/g;
/** 是否仍含可朗读字符 */
const HAS_SPEAKABLE_RE = /[\p{L}\p{N}]/u;

/** 行首前缀判定结果 */
export type PrefixDecision =
  | { kind: 'undecided' }
  | { kind: 'prose'; text: string }
  | { kind: 'marker'; spoken: string }
  | { kind: 'swallow' }
  | { kind: 'fence'; fence: string };

/** 行首前缀归类 */
export function classifyPrefix(prefix: string): PrefixDecision {
  if (prefix === '|') {
    return { kind: 'swallow' };
  }
  if (/^(?:`{3}|~{3})/.test(prefix)) {
    return { kind: 'fence', fence: prefix.slice(0, 3) };
  }
  if (/^#{1,6}[ \t]/.test(prefix)) {
    return { kind: 'marker', spoken: '' };
  }
  if (/^[-*+][ \t]/.test(prefix)) {
    return { kind: 'marker', spoken: '' };
  }
  const numbered = /^(\d{1,3})[.)][ \t]/.exec(prefix);
  if (numbered) {
    return { kind: 'marker', spoken: `${numbered[1]}，` };
  }
  if (/^>+[ \t]/.test(prefix)) {
    return { kind: 'prose', text: prefix.replace(/^>+[ \t]?/, '') };
  }
  if (UNDECIDED_PREFIX_RE.test(prefix)) {
    return { kind: 'undecided' };
  }
  return { kind: 'prose', text: prefix };
}

/** 是否跟随真实边界：中文标点直接切，ASCII 标点需空白或结尾 */
function hasBoundaryAfter(text: string, cut: number, punct: string): boolean {
  if (/[。！？；：，、…—–]/.test(punct)) {
    return true;
  }
  const next = text[cut] ?? '';
  return next === '' || /[\s)\]"'»”’]/.test(next);
}

/** 网址取域名，便于朗读 */
function speakableUrl(url: string): string {
  return url
    .replace(/^[a-z][\w+.-]*:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/[/?#].*$/, '');
}

/** 单片段归一化为可朗读文本，纯标记返回空串 */
export function normalizeSpeakable(raw: string): string {
  const spoken = raw
    .replace(IMAGE_RE, '$1')
    .replace(LINK_RE, '$1')
    .replace(AUTOLINK_RE, (_match, url: string) => speakableUrl(url))
    .replace(BARE_URL_RE, (url) => speakableUrl(url))
    .replace(INLINE_CODE_RE, '$1')
    .replace(BOLD_STRIKE_RE, '')
    .replace(EMPHASIS_ASTERISK_RE, '')
    .replace(EMPHASIS_UNDERSCORE_RE, '$1')
    .replace(HTML_TAG_RE, ' ')
    .replace(HR_INLINE_RE, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return HAS_SPEAKABLE_RE.test(spoken) ? spoken : '';
}

/** 查找可用的句末切点，返回切分位置，-1 表示无 */
export function findSentenceCut(text: string, min: number): number {
  SENTENCE_BOUNDARY_RE.lastIndex = 0;
  for (let match = SENTENCE_BOUNDARY_RE.exec(text); match; match = SENTENCE_BOUNDARY_RE.exec(text)) {
    const cut = match.index + match[0].length;
    if (cut < min) {
      continue;
    }
    // 网址、域名中的 ASCII 点号不视为句末
    if (!hasBoundaryAfter(text, cut, match[0][0] ?? '')) {
      continue;
    }
    const head = text.slice(0, cut);
    if (ABBREVIATION_RE.test(head.trimEnd())) {
      continue;
    }
    if ((head.match(/`/g)?.length ?? 0) % 2 !== 0) {
      continue;
    }
    // 小数点不切分：前一字与后一字都是数字
    if (match[0].startsWith('.') && /\d$/.test(head.slice(0, -1)) && /\d/.test(text[cut] ?? '')) {
      continue;
    }
    return cut;
  }
  return -1;
}

/** 查找从句切点，返回切分位置，-1 表示无 */
export function findClauseCut(text: string, min: number): number {
  CLAUSE_BOUNDARY_RE.lastIndex = 0;
  for (let match = CLAUSE_BOUNDARY_RE.exec(text); match; match = CLAUSE_BOUNDARY_RE.exec(text)) {
    const cut = match.index + match[0].length;
    if (cut >= min && hasBoundaryAfter(text, cut, match[0][0] ?? '')) {
      return cut;
    }
  }
  return -1;
}

/** 在长度区间内取最靠后的从句切点，-1 表示无 */
export function findLastClauseCut(text: string, min: number, max: number): number {
  CLAUSE_BOUNDARY_RE.lastIndex = 0;
  let best = -1;
  for (let match = CLAUSE_BOUNDARY_RE.exec(text); match; match = CLAUSE_BOUNDARY_RE.exec(text)) {
    const cut = match.index + match[0].length;
    if (cut > max) {
      break;
    }
    if (cut >= min && hasBoundaryAfter(text, cut, match[0][0] ?? '')) {
      best = cut;
    }
  }
  return best;
}

/** 无标点时按空白或上限强制切分 */
export function findForcedCut(text: string, max: number): number {
  const space = text.lastIndexOf(' ', max);
  return space > 0 ? space + 1 : Math.min(max, text.length);
}
