import React, { Dispatch, SetStateAction, useCallback } from 'react';
import { message } from 'antd';
import { createExportFileName, createImportSuccessText } from './bookmarkFileUtils';
import { BookmarkManagerProps } from './types';

/**
 * 文件动作参数
 */
interface UseBookmarkFileActionsParams {
  /** 书签栏根目录 ID */
  bookmarkBarId: string;

  /** 设置导入状态 */
  setImporting: Dispatch<SetStateAction<boolean>>;

  /** 设置导出状态 */
  setExporting: Dispatch<SetStateAction<boolean>>;

  /** 设置菜单状态 */
  setMenuOpen: Dispatch<SetStateAction<boolean>>;

  /** 设置选中文件夹 */
  setSelectedFolderId: Dispatch<SetStateAction<string>>;

  /** 导入书签 */
  onImportBookmarks: BookmarkManagerProps['onImportBookmarks'];

  /** 导出书签 */
  onExportBookmarks: BookmarkManagerProps['onExportBookmarks'];
}

/**
 * 书签文件导入导出动作
 */
export const useBookmarkFileActions = ({
  bookmarkBarId,
  setImporting,
  setExporting,
  setMenuOpen,
  setSelectedFolderId,
  onImportBookmarks,
  onExportBookmarks,
}: UseBookmarkFileActionsParams) => {
  /**
   * 处理书签导入
   */
  const handleImportFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      setMenuOpen(false);

      if (!file) {
        return;
      }

      setImporting(true);
      try {
        const htmlText = await file.text();
        const result = await onImportBookmarks(htmlText);
        setSelectedFolderId(bookmarkBarId);
        message.success(createImportSuccessText(result));
      } catch (error) {
        message.error(error instanceof Error ? error.message : '导入书签失败');
      } finally {
        setImporting(false);
      }
    },
    [bookmarkBarId, onImportBookmarks, setImporting, setMenuOpen, setSelectedFolderId],
  );

  /**
   * 处理书签导出
   */
  const handleExportBookmarks = useCallback(async () => {
    setExporting(true);
    setMenuOpen(false);
    try {
      const htmlText = await onExportBookmarks();
      const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = createExportFileName();
      link.click();
      URL.revokeObjectURL(url);
      message.success('书签已导出');
    } catch {
      message.error('导出书签失败');
    } finally {
      setExporting(false);
    }
  }, [onExportBookmarks, setExporting, setMenuOpen]);

  return {
    handleImportFileChange,
    handleExportBookmarks,
  };
};
