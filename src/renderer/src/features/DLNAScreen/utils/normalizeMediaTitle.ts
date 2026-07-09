/** 从文件路径中提取文件名作为媒体标题 */
export const normalizeMediaTitle = (pathValue: string): string => {
  const idx = Math.max(pathValue.lastIndexOf('/'), pathValue.lastIndexOf('\\'));
  return idx >= 0 ? pathValue.slice(idx + 1) : pathValue;
};
