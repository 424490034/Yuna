/**
 * 将多行文本拆分为去空行的数组
 * @param value 多行文本
 * @returns 行数组
 */
export const toLines = (value?: string): string[] =>
  (value ?? '')
    .split(/\r?\n/g)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
