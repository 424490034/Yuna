/**
 * writeConventionCore — 覆盖写回时保留被替换文本文件既有约定的纯核心。
 *
 * 约定：
 * - 行尾：被替换文件首个换行为 CRLF 时，纯 LF 的新内容写回前恢复 CRLF，
 *   避免 Windows 仓库被整文件改写行尾；内容已含 CR 或文件本身为 LF 时保持原样；
 * - BOM：由写入编码承载（`utf8-bom`/`utf16*-bom`），本核心只负责在回执中如实说明。
 */

/** 被替换文件的文本书写约定 */
export interface WriteConvention {
  /** 是否使用 CRLF 行尾 */
  crlf: boolean;
  /** 是否带 BOM（编码为 BOM 变体） */
  bom: boolean;
  /** 实际解码编码（BOM 回执文案据此生成） */
  encoding: string;
}

/** BOM 编码的可读名称（未知编码回退为大写编码名 + BOM） */
const BOM_ENCODING_LABELS: Record<string, string> = {
  'utf8-bom': 'UTF-8 BOM',
  'utf16le-bom': 'UTF-16LE BOM',
  'utf16be-bom': 'UTF-16BE BOM',
};

/** 取 BOM 回执文案（按实际编码） */
function bomEncodingLabel(encoding: string): string {
  return BOM_ENCODING_LABELS[encoding.toLowerCase()] ?? `${encoding.toUpperCase()} BOM`;
}

/** 判定文本首个换行是否为 CRLF */
export function hasCrlfLineEnding(text: string): boolean {
  const lf = text.indexOf('\n');
  return lf > 0 && text[lf - 1] === '\r';
}

/** 编码是否为 BOM 变体（utf8-bom / utf16le-bom / utf16be-bom） */
function isBomEncoding(encoding: string): boolean {
  return encoding.toLowerCase().endsWith('-bom');
}

/**
 * 从被替换文件文本与解码编码推断书写约定。
 * @param previousText 被替换文件解码后的文本（BOM 已被剥离）
 * @param encoding 解码编码（BOM 变体即表示原文件带 BOM）
 */
export function detectWriteConvention(previousText: string, encoding: string): WriteConvention {
  return {
    crlf: hasCrlfLineEnding(previousText),
    bom: isBomEncoding(encoding),
    encoding,
  };
}

/**
 * 按约定变换待写内容：仅把纯 LF 内容恢复为 CRLF。
 * BOM 由调用方以原编码写入承载，故不在此处拼接 BOM 字符（避免双 BOM）。
 * @param content 模型给出的待写内容
 * @param convention 被替换文件的书写约定
 */
export function applyWriteConvention(content: string, convention: WriteConvention): string {
  if (!convention.crlf || content.length === 0) {
    return content;
  }
  if (!content.includes('\n') || content.includes('\r')) {
    return content;
  }
  return content.replace(/\n/g, '\r\n');
}

/**
 * 构建写回回执中的保留说明；无保留约定时返回 undefined。
 * @param convention 被替换文件的书写约定
 */
export function buildWriteConventionNote(convention: WriteConvention): string | undefined {
  const kept: string[] = [];
  if (convention.crlf) {
    kept.push('CRLF line endings');
  }
  if (convention.bom) {
    kept.push(bomEncodingLabel(convention.encoding));
  }
  return kept.length === 0 ? undefined : `Note: kept the replaced file's ${kept.join(' and ')}.`;
}
