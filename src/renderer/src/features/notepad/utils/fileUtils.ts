import { DocumentType } from '../types/document';

/**
 * 从文件路径提取文件名（含扩展名）
 */
export const getFileName = (filePath: string): string => {
  const parts = filePath.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || '无标题';
};

/**
 * 根据文件扩展名推断文档类型
 * @param filePath - 文件路径
 * @returns 文档类型
 */
export const inferDocTypeFromExt = (filePath: string): DocumentType => {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';

  switch (ext) {
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'work':
      return 'work';
    case 'txt':
    default:
      return 'txt';
  }
};
