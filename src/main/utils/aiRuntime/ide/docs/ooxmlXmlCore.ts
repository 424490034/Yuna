/**
 * OOXML 文本转义与公共片段
 *
 * 口径：只处理 XML 必需转义与控制字符剔除，避免生成不可解析的包。
 */

/** XML 非法控制字符 */
function stripInvalidXml(text: string): string {
  let result = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const invalid = code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d;
    if (!invalid) result += char;
  }
  return result;
}

/**
 * 转义文本节点
 *
 * @param text 原文
 * @returns 转义结果
 */
export function escapeXml(text: string): string {
  return stripInvalidXml(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * 转义属性值
 *
 * @param text 原文
 * @returns 转义结果
 */
export function escapeAttribute(text: string): string {
  return escapeXml(text).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/**
 * 生成 XML 声明
 *
 * @returns 声明文本
 */
export function xmlDeclaration(): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
}
