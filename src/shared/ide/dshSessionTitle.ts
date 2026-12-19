/** 会话标题的终端安全归一化与 UTF-8 预算截断。 */

/** 操作系统控制序列，包括没有终止符的尾部。 */
  // eslint-disable-next-line no-control-regex
const OSC_SEQUENCE = /(?:\u001B\]|\u009D)(?:(?!\u0007|\u001B\\)[\s\S])*(?:\u0007|\u001B\\|$)/gu;
/** 控制序列引导符开头的 CSI 序列。 */
// eslint-disable-next-line no-control-regex
const CSI_SEQUENCE = /(?:\u001B\[|\u009B)[0-?]*[ -/]*[@-~]/gu;
/** 剩余的两字节 ESC 序列。 */
// eslint-disable-next-line no-control-regex
const ESC_SEQUENCE = /\u001B[@-_]/gu;
/** 除空白外的 C0 与 C1 控制字符。 */
  // eslint-disable-next-line no-control-regex
const CONTROL_CHARACTER = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu;
/** 制造错误显示结果的方向与不可见控制字符。 */
const DIRECTIONAL_CONTROL = /[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/gu;
/** 官方会话标题的默认 UTF-8 字节预算。 */
export const DSH_SESSION_TITLE_MAX_BYTES = 80;

/** 拒绝无效的公开正整数限制。 */
function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
}

/** 去除控制序列并折叠为单行标题文本。 */
function cleanTitleText(input: string): string {
  return input
    .replace(OSC_SEQUENCE, '')
    .replace(CSI_SEQUENCE, '')
    .replace(ESC_SEQUENCE, '')
    .replace(CONTROL_CHARACTER, '')
    .replace(DIRECTIONAL_CONTROL, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** 计算一个完整 Unicode 码点的 UTF-8 字节数。 */
function codePointBytes(character: string): number {
  const codePoint = character.codePointAt(0) ?? 0;
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/** 按 UTF-8 字节预算截取完整码点前缀。 */
export function truncateDshSessionTitle(input: string, maxBytes: number): string {
  assertPositiveInteger('maxBytes', maxBytes);
  let used = 0;
  let output = '';
  for (const character of input) {
    const bytes = codePointBytes(character);
    if (used + bytes > maxBytes) break;
    output += character;
    used += bytes;
  }
  return output;
}

/** 将用户标题归一化为官方接受的单行、限额文本。 */
export function normalizeDshSessionTitle(
  input: string,
  maxBytes: number = DSH_SESSION_TITLE_MAX_BYTES,
): string {
  return truncateDshSessionTitle(cleanTitleText(input), maxBytes).trimEnd();
}
