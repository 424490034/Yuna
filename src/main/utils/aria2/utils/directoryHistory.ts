/** 目录历史默认保留数量 */
export const DIRECTORY_HISTORY_LIMIT = 10;

/**
 * 更新目录历史
 * 最新目录置顶，去重并限制保留数量
 * @param history 现有历史
 * @param directory 新目录
 * @param limit 保留数量
 * @returns 更新后的历史
 */
export const updateDirectoryHistory = (
  history: string[] | undefined,
  directory: string,
  limit = DIRECTORY_HISTORY_LIMIT,
): string[] => {
  const value = directory.trim();
  if (!value) {
    return history ?? [];
  }
  const safeLimit = Math.max(1, Math.floor(limit));
  const rest = (history ?? []).filter((item) => item.trim() !== value);
  return [value, ...rest].slice(0, safeLimit);
};
