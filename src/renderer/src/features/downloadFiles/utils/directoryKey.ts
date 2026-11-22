/**
 * 生成目录去重键
 * 去除首尾空白、统一分隔符并忽略大小写，仅用于界面比较
 * @param directory 目录
 * @returns 去重键
 */
export const normalizeDirectoryKey = (directory: string): string => {
  const value = directory.trim();
  if (!value) {
    return '';
  }
  const unified = value.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  const trimmed = unified.length > 1 ? unified.replace(/\/+$/, '') : unified;
  return trimmed.toLowerCase();
};

/**
 * 判断目录是否在列表中
 * @param list 目录列表
 * @param directory 目标目录
 * @returns 是否存在
 */
export const containsDirectory = (
  list: string[],
  directory: string,
): boolean => {
  const key = normalizeDirectoryKey(directory);
  if (!key) {
    return false;
  }
  return list.some((item) => normalizeDirectoryKey(item) === key);
};
