/**
 * 会话 HTML 导出：上下文转义与长度截断
 *
 * 口径：
 * - 文本、属性、脚本、样式四类上下文分别提供转义入口；
 * - 转义只做字符替换，不改变内容语义；
 * - 截断按 UTF-8 字节或字符边界回退，避免产生半个字符。
 */

/** UTF-8 编码器（复用实例，避免逐次创建） */
const UTF8_ENCODER = new TextEncoder();

/**
 * 计算 UTF-8 字节长度
 *
 * @param text 文本
 * @returns 字节数
 */
export function utf8ByteLength(text: string): number {
  return UTF8_ENCODER.encode(text).length;
}

/**
 * 文本上下文转义（& < > " '）
 *
 * @param text 原始文本
 * @returns 可安全放入 HTML 文本节点的字符串
 */
export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 属性上下文转义（文本转义基础上追加反引号）
 *
 * @param text 原始文本
 * @returns 可安全放入双引号属性的字符串
 */
export function escapeHtmlAttribute(text: string): string {
  return escapeHtmlText(text).replace(/`/g, '&#96;');
}

/**
 * 脚本内容转义（阻断标签闭合与行分隔符注入）
 *
 * @param text 原始文本
 * @returns 可安全放入内联脚本字符串的转义文本
 */
export function escapeScriptContent(text: string): string {
  return text
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/`/g, '\\u0060');
}

/**
 * 样式内容转义（阻断标签闭合）
 *
 * @param text 原始文本
 * @returns 可安全放入内联样式表的转义文本
 */
export function escapeStyleContent(text: string): string {
  return text
    .replace(/&/g, '\\26 ')
    .replace(/</g, '\\3c ')
    .replace(/>/g, '\\3e ');
}

/** 字符截断结果 */
export interface TruncatedText {
  /** 截断后的文本 */
  text: string;
  /** 是否发生截断 */
  truncated: boolean;
}

/**
 * 按 UTF-8 字节上限截断文本
 *
 * @param text 原始文本
 * @param maxBytes 字节上限
 * @param marker 截断标记（计入上限）
 * @returns 截断结果
 */
export function truncateTextToBytes(
  text: string,
  maxBytes: number,
  marker: string,
): TruncatedText {
  if (text.length === 0) {
    return { text: '', truncated: false };
  }
  if (maxBytes <= 0) {
    return { text: '', truncated: true };
  }
  if (utf8ByteLength(text) <= maxBytes) {
    return { text, truncated: false };
  }
  const budget = Math.max(0, maxBytes - utf8ByteLength(marker));
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (utf8ByteLength(text.slice(0, mid)) <= budget) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  // info 回退半个代理对，避免截出孤立的高位字符
  if (low > 0 && low < text.length) {
    const code = text.charCodeAt(low - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      low -= 1;
    }
  }
  return { text: text.slice(0, low) + marker, truncated: true };
}

/**
 * 按字符上限截断文本
 *
 * @param text 原始文本
 * @param maxChars 字符上限
 * @param marker 截断标记（缺省省略号）
 * @returns 截断结果
 */
export function truncateTextToChars(
  text: string,
  maxChars: number,
  marker = '…',
): TruncatedText {
  if (text.length === 0) {
    return { text: '', truncated: false };
  }
  if (maxChars <= 0) {
    return { text: '', truncated: true };
  }
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  let cut = Math.max(0, maxChars - marker.length);
  // info 回退半个代理对，避免截出孤立的高位字符
  if (cut > 0) {
    const code = text.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      cut -= 1;
    }
  }
  return { text: text.slice(0, cut) + marker, truncated: true };
}
