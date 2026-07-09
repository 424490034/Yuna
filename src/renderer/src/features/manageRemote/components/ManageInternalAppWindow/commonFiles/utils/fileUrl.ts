import { convertFilePath } from '../../../../utils/fileUrl';

// info 将本地文件路径转换为可通过 HTTP 代理访问的 URL
export const commonFilePathToUrl = (filePath: string): string => {
  return convertFilePath(filePath) ?? '';
};
