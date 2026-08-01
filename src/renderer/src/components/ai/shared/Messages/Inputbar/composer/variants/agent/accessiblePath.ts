// info 文件路径可访问性检查工具
// info 判断文件路径是否在 Agent 工作区可访问路径范围内

// info 规范化路径分隔符为统一格式
const normalizeSeparators = (value: string): string => value.replace(/\\/g, '/');

// info 添加尾部斜杠以确保前缀匹配正确
const withTrailingSlash = (value: string): string => (value.endsWith('/') ? value : `${value}/`);

// info 查找匹配的可访问基础路径
const findAccessibleBasePath = (
  filePath: string,
  accessiblePaths: readonly string[],
): string | null => {
  const normalizedFilePath = normalizeSeparators(filePath);

  for (const basePath of accessiblePaths) {
    const normalizedBasePath = normalizeSeparators(basePath);
    // info 精确匹配或前缀匹配
    if (
      normalizedFilePath === normalizedBasePath ||
      normalizedFilePath.startsWith(withTrailingSlash(normalizedBasePath))
    ) {
      return normalizedBasePath;
    }
  }

  return null;
};

// info 判断文件路径是否在可访问路径范围内
export const isPathWithinAccessiblePath = (
  filePath: string,
  accessiblePaths: readonly string[],
): boolean => findAccessibleBasePath(filePath, accessiblePaths) !== null;

// info 验证路径是否可访问，不可访问时返回 null
export const validateAccessiblePath = (
  filePath: string,
  accessiblePaths: readonly string[],
): string | null => {
  if (isPathWithinAccessiblePath(filePath, accessiblePaths)) {
    return normalizeSeparators(filePath);
  }
  return null;
};

// info 获取文件路径相对于可访问基础路径的相对路径
export const getAccessiblePathRelativePath = (
  filePath: string,
  accessiblePaths: readonly string[],
): string => {
  const basePath = findAccessibleBasePath(filePath, accessiblePaths);
  if (basePath === null) {
    return filePath;
  }
  return normalizeSeparators(filePath).slice(withTrailingSlash(basePath).length);
};