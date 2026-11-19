/**
 * 读取字符串声明
 * @param claims 声明集合
 * @param key 字段名
 * @returns 字符串或空字符串
 */
export const readClaimString = (
  claims: Record<string, unknown>,
  key: string,
): string => {
  const value = claims[key];
  return typeof value === 'string' ? value.trim() : '';
};

/**
 * 读取字符串列表声明，支持数组与空格/逗号分隔字符串
 * @param claims 声明集合
 * @param key 字段名
 * @returns 字符串列表
 */
export const readClaimStringArray = (
  claims: Record<string, unknown>,
  key: string,
): string[] => {
  const value = claims[key];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  if (typeof value === 'string') {
    return value
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return [];
};
