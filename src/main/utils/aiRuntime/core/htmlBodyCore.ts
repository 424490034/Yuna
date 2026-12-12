/**
 * HTML 错误页识别与摘要。
 *
 * 口径：
 * - 依据 content-type 或文档头判定 HTML 错误正文；
 * - 摘要优先取 `<title>`，否则剥离脚本/样式/矢量图等噪声后取正文；
 * - 摘要压成单行并限长，避免大段标签原样暴露给用户。
 */

/** HTML 文档头（`<!doctype html>` 或 `<html>` 开头） */
const HTML_DOCUMENT_PATTERN = /^\s*(?:<!doctype\s+html\b|<html\b)/i;

/** `<title>` 内容 */
const HTML_TITLE_PATTERN = /<title\b[^>]*>([\s\S]*?)<\/title>/i;

/** 需剥离的噪声块（脚本/样式/矢量图等） */
const HTML_NOISE_BLOCK_PATTERN = /<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

/** 任意标签 */
const HTML_TAG_PATTERN = /<[^>]*>/g;

/** 摘要最大字符数 */
const MAX_HTML_SUMMARY_CHARS = 200;

/** 常用 HTML 实体表 */
const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

/** 解码常用 HTML 实体 */
function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(?:amp|lt|gt|quot|#39|#x27|apos|nbsp);/gi,
    (match) => HTML_ENTITIES[match.toLowerCase()] ?? match,
  );
}

/** 去标签、解实体、压空白并限长 */
function cleanHtmlFragment(fragment: string): string {
  const text = decodeHtmlEntities(fragment.replace(HTML_TAG_PATTERN, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= MAX_HTML_SUMMARY_CHARS) {
    return text;
  }
  return text.slice(0, MAX_HTML_SUMMARY_CHARS);
}

/**
 * 判断错误正文是否为 HTML 文档（按 content-type 或文档头）。
 *
 * @param body 错误正文
 * @param contentType content-type 响应头
 */
export function isHtmlErrorBody(body: string, contentType?: string | null): boolean {
  if (contentType?.toLowerCase().includes('text/html')) {
    return true;
  }
  return HTML_DOCUMENT_PATTERN.test(body);
}

/**
 * 从 HTML 错误页提取单行摘要（优先 `<title>`，否则剥离噪声后取正文）。
 *
 * @param body 错误正文
 * @param status HTTP 状态码（无正文可用时写入回落说明）
 * @param contentType content-type 响应头
 * @returns 摘要；非 HTML 时返回 undefined
 */
export function summarizeHtmlErrorBody(
  body: string,
  status?: number,
  contentType?: string | null,
): string | undefined {
  if (!isHtmlErrorBody(body, contentType)) {
    return undefined;
  }

  const titleMatch = HTML_TITLE_PATTERN.exec(body);
  if (titleMatch) {
    const title = cleanHtmlFragment(titleMatch[1] ?? '');
    if (title.length > 0) {
      return title;
    }
  }

  const stripped = cleanHtmlFragment(body.replace(HTML_NOISE_BLOCK_PATTERN, ' '));
  if (stripped.length > 0) {
    return stripped;
  }

  return status !== undefined ? `HTTP ${status} HTML error page` : 'HTML error page';
}
