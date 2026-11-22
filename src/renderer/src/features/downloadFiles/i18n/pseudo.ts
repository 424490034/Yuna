/** 伪语言标识，用于截断与溢出测试 */
export const PSEUDO_LOCALE = 'en-XA';

/** 伪语言元音映射 */
const PSEUDO_MAP: Record<string, string> = {
  a: 'å',
  e: 'é',
  i: 'î',
  o: 'ö',
  u: 'ü',
  A: 'Å',
  E: 'É',
  I: 'Î',
  O: 'Ö',
  U: 'Ü',
};

/**
 * 判断是否为伪语言
 * @param value 语言值
 * @returns 是否为伪语言
 */
export const isPseudoLocale = (value: unknown): boolean =>
  typeof value === 'string' && value.trim().toLowerCase() === 'en-xa';

/**
 * 将英文文本转换为伪语言
 * 通过拉长元音并加括号模拟长文案，便于观察截断与溢出
 * @param text 原始文本
 * @returns 伪语言文本
 */
export const toPseudo = (text: string): string => {
  if (!text) {
    return text;
  }
  if (text.startsWith('[') && text.endsWith(']')) {
    return text;
  }
  const accented = text.replace(/[aeiouAEIOU]/g, (letter) => PSEUDO_MAP[letter] ?? letter);
  const padding = '·'.repeat(Math.max(1, Math.ceil(accented.length * 0.3)));
  return `[${accented}${padding}]`;
};
