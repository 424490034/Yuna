/** 目录历史默认保留数量 */
export const DIRECTORY_HISTORY_LIMIT = 10;

/** 收藏目录默认保留数量 */
export const DIRECTORY_FAVORITE_LIMIT = 20;

/**
 * 归一化目录去重键
 * 去除首尾空白、统一分隔符并忽略大小写，仅用于比较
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
 * 解析列表保留数量
 * @param limit 原始数量
 * @returns 有效数量，未传入时返回 undefined
 */
const resolveLimit = (limit?: number): number | undefined => {
  if (limit === undefined) {
    return undefined;
  }
  if (!Number.isFinite(limit)) {
    return 1;
  }
  return Math.max(1, Math.floor(limit));
};

/**
 * 归一化目录列表
 * 过滤空值与非字符串，按去重键保留首次出现的展示路径
 * @param list 原始列表
 * @param limit 可选保留数量
 * @returns 归一化后的列表
 */
export const normalizeDirectoryList = (
  list: unknown,
  limit?: number,
): string[] => {
  if (!Array.isArray(list)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') {
      continue;
    }
    const value = item.trim();
    const key = normalizeDirectoryKey(value);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(value);
  }
  const safeLimit = resolveLimit(limit);
  return safeLimit === undefined ? result : result.slice(0, safeLimit);
};

/**
 * 添加收藏目录
 * 忽略空目录与重复项，超出上限时保留最新的目录
 * @param favorites 现有收藏
 * @param directory 新目录
 * @param limit 保留数量
 * @returns 更新后的收藏
 */
export const addFavoriteDirectory = (
  favorites: string[] | undefined,
  directory: string,
  limit = DIRECTORY_FAVORITE_LIMIT,
): string[] => {
  const safeLimit = resolveLimit(limit) ?? DIRECTORY_FAVORITE_LIMIT;
  const base = normalizeDirectoryList(favorites, safeLimit);
  const value = directory.trim();
  const key = normalizeDirectoryKey(value);
  if (!key || base.some((item) => normalizeDirectoryKey(item) === key)) {
    return base;
  }
  return [...base, value].slice(-safeLimit);
};

/**
 * 移除收藏目录
 * @param favorites 现有收藏
 * @param directory 待移除目录
 * @param limit 保留数量
 * @returns 更新后的收藏
 */
export const removeFavoriteDirectory = (
  favorites: string[] | undefined,
  directory: string,
  limit = DIRECTORY_FAVORITE_LIMIT,
): string[] => {
  const safeLimit = resolveLimit(limit) ?? DIRECTORY_FAVORITE_LIMIT;
  const base = normalizeDirectoryList(favorites, safeLimit);
  const key = normalizeDirectoryKey(directory);
  if (!key) {
    return base;
  }
  return base.filter((item) => normalizeDirectoryKey(item) !== key);
};

/**
 * 切换收藏目录
 * @param favorites 现有收藏
 * @param directory 目标目录
 * @param limit 保留数量
 * @returns 更新后的收藏
 */
export const toggleFavoriteDirectory = (
  favorites: string[] | undefined,
  directory: string,
  limit = DIRECTORY_FAVORITE_LIMIT,
): string[] => {
  const key = normalizeDirectoryKey(directory);
  if (!key) {
    return normalizeDirectoryList(favorites, limit ?? DIRECTORY_FAVORITE_LIMIT);
  }
  const exists = (favorites ?? []).some(
    (item) => normalizeDirectoryKey(item) === key,
  );
  return exists
    ? removeFavoriteDirectory(favorites, directory, limit)
    : addFavoriteDirectory(favorites, directory, limit);
};

/**
 * 移除历史目录
 * @param history 现有历史
 * @param directory 待移除目录
 * @param limit 保留数量
 * @returns 更新后的历史
 */
export const removeDirectoryHistory = (
  history: string[] | undefined,
  directory: string,
  limit = DIRECTORY_HISTORY_LIMIT,
): string[] => {
  const safeLimit = resolveLimit(limit) ?? DIRECTORY_HISTORY_LIMIT;
  const base = normalizeDirectoryList(history, safeLimit);
  const key = normalizeDirectoryKey(directory);
  if (!key) {
    return base;
  }
  return base.filter((item) => normalizeDirectoryKey(item) !== key);
};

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
