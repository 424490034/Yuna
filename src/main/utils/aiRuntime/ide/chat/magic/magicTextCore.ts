/**
 * magicTextCore — magic 编辑文本归一。
 *
 * 编辑引擎按 LF 快照匹配，写回时恢复原始行尾与 BOM，
 * 保证 CRLF / BOM 文件不被 magic 编辑悄悄改写格式。
 */

/** UTF-8 BOM 字符 */
const BOM = '\uFEFF';

/** 行尾风格 */
export type MagicLineEnding = '\r\n' | '\n';

/** 探测首个行尾风格（无换行或首个为 LF 时按 LF） */
export function detectMagicLineEnding(content: string): MagicLineEnding {
  const crlfIndex = content.indexOf('\r\n');
  const lfIndex = content.indexOf('\n');
  if (lfIndex === -1 || crlfIndex === -1) {
    return '\n';
  }
  return crlfIndex < lfIndex ? '\r\n' : '\n';
}

/** 把 CRLF 归一为 LF（孤立 CR 视为正文，与编辑器行号口径一致） */
export function normalizeMagicToLF(text: string): string {
  return text.indexOf('\r') === -1 ? text : text.replace(/\r\n/g, '\n');
}

/** 用指定行尾重编码 LF 文本 */
export function restoreMagicLineEndings(text: string, ending: MagicLineEnding): string {
  return ending === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
}

/** 剥离并保留 UTF-8 BOM（写回时可原样恢复） */
export function stripMagicBom(content: string): { bom: string; text: string } {
  return content.startsWith(BOM) ? { bom: BOM, text: content.slice(1) } : { bom: '', text: content };
}
