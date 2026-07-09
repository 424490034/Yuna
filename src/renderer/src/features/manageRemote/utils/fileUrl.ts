import { ManageApiUrl } from '../../../../../main/utils/nodeServer/consts/pageRouter';

/**
 * 将本地文件路径转换为可通过 HTTP 代理访问的 URL
 * 支持以下格式：
 * - file:///D:/path → HTTP 代理
 * - file://D:/path → HTTP 代理
 * - D:\path\to\file → HTTP 代理
 * - D:/path/to/file → HTTP 代理
 * - http:// 或 https:// → 原样返回
 */
export const convertFilePath = (
  filePath: string | undefined,
): string | undefined => {
  if (!filePath) return undefined;

  // info 已经是 HTTP URL，直接返回
  if (
    filePath.startsWith('http://') ||
    filePath.startsWith('https://')
  ) {
    return filePath;
  }

  // info file:// 协议，提取路径部分
  let fsPath = filePath;
  if (filePath.startsWith('file:///')) {
    fsPath = decodeURIComponent(filePath.slice(8));
  } else if (filePath.startsWith('file://')) {
    fsPath = decodeURIComponent(filePath.slice(7));
  } else if (filePath.startsWith('file:')) {
    fsPath = decodeURIComponent(filePath.slice(5));
  }

  // info Windows 盘符路径（如 D:\ 或 D:/），通过 nodeServer 代理访问
  if (/^[a-zA-Z]:[\\/]/.test(fsPath)) {
    return `${window.location.origin}${ManageApiUrl.LocalResource}?path=${encodeURIComponent(fsPath)}`;
  }

  return filePath;
};
