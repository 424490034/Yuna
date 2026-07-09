import { BookmarkImportResult } from '../../../types';

/**
 * 创建导出文件名
 */
export const createExportFileName = (): string => {
  const now = new Date();
  const pad = (value: number) => value.toString().padStart(2, '0');

  return `edge_bookmarks_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate(),
  )}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.html`;
};

/**
 * 创建导入成功文案
 */
export const createImportSuccessText = (result: BookmarkImportResult): string => {
  return `已导入 ${result.importedBookmarks} 个书签、${result.importedFolders} 个文件夹，跳过 ${result.skippedBookmarks} 个重复项`;
};
