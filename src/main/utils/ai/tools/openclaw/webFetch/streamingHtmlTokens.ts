/**
 * streamingHtmlTokens — 流式 HTML 解析使用的标签表与纯工具函数
 */

/** 整块跳过的非正文标签 */
export const SKIP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'textarea',
  'header',
  'footer',
  'nav',
  'aside',
  'svg',
  'canvas',
  'iframe',
  'object',
  'embed',
]);

/** 块级标签，关闭或开启时输出换行分隔 */
export const BLOCK_TAGS = new Set([
  'address',
  'article',
  'blockquote',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'li',
  'main',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tr',
  'ul',
]);

/** 未完成标签默认保留上限 */
export const DEFAULT_PENDING_TAG_CHARS = 4096;

/** 实体尾部最大保留长度 */
export const ENTITY_TAIL_MAX_CHARS = 12;

/** 标签对正文的影响类型 */
export type HtmlTagAction =
  | { kind: 'skip'; name: string }
  | { kind: 'title' }
  | { kind: 'newline' }
  | { kind: 'ignore' };

/** 安全转换数字实体，非法码点返回空串 */
function fromCodePointSafe(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) {
    return '';
  }
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

/** 解码常见 HTML 实体与数字实体 */
export function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      fromCodePointSafe(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/gi, (_, dec: string) => fromCodePointSafe(Number.parseInt(dec, 10)));
}

/** 合并正文空白，保持段落换行 */
export function normalizeText(value: string): string {
  return value
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** 判断 `<` 后是否为标签起始字符，否则按字面量处理 */
export function isTagStart(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 47 ||
    code === 33 ||
    code === 63
  );
}

/** 从标签文本中解析标签名 */
export function parseTagName(tag: string): string {
  let index = 1;
  if (tag[index] === '/') {
    index += 1;
  }
  while (index < tag.length && /\s/.test(tag[index])) {
    index += 1;
  }
  const start = index;
  while (index < tag.length) {
    const code = tag.charCodeAt(index);
    const nameChar =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 58 ||
      code === 45;
    if (!nameChar) {
      break;
    }
    index += 1;
  }
  return tag.slice(start, index).toLowerCase();
}

/** 把文本尾部未完成的实体拆出，等待下一块补全 */
export function splitEntityTail(text: string): { body: string; tail: string } {
  const amp = text.lastIndexOf('&');
  if (amp < 0) {
    return { body: text, tail: '' };
  }
  const tail = text.slice(amp);
  if (tail.includes(';') || tail.length > ENTITY_TAIL_MAX_CHARS) {
    return { body: text, tail: '' };
  }
  return { body: text.slice(0, amp), tail };
}

/** 根据完整标签判定对正文的影响 */
export function classifyTag(tag: string): HtmlTagAction {
  if (tag.startsWith('<!') || tag.startsWith('<?')) {
    return { kind: 'ignore' };
  }
  const closing = tag[1] === '/';
  const name = parseTagName(tag);
  if (!name) {
    return { kind: 'ignore' };
  }
  if (SKIP_CONTENT_TAGS.has(name) && !closing) {
    return { kind: 'skip', name };
  }
  if (name === 'title' && !closing) {
    return { kind: 'title' };
  }
  if (name === 'br' || BLOCK_TAGS.has(name)) {
    return { kind: 'newline' };
  }
  return { kind: 'ignore' };
}
