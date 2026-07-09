// info 本地文件路径转换为 file 协议地址
export const commonFilePathToUrl = (filePath: string): string => {
  const normalizedPath = filePath.replace(/\\/g, '/');
  const absolutePath = normalizedPath.startsWith('/')
    ? normalizedPath
    : `/${normalizedPath}`;

  return `file://${encodeURI(absolutePath)}`;
};
