/**
 * 截断文本并追加省略号
 * @param text 原始文本
 * @param max 最大长度
 * @returns 截断后的文本
 */
export const truncateText = (text: string, max: number): string => {
  const value = text.trim();
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, Math.max(0, max - 1))}…`;
};
