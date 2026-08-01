// info Web Browser 书签同步 Hook
// info 封装书签 CRUD 操作的同步逻辑，支持文件夹层级结构

import { useState, useCallback, useEffect } from 'react';
import {
  SyncApiClient,
  WebBrowserBookmarkData,
  WebBrowserBookmarkSaveRequest,
} from './apiClient';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';

// info 书签同步 Hook
export function useWebBrowserBookmarkSync(
  client: SyncApiClient,
): {
  // info 书签列表
  bookmarks: WebBrowserBookmarkData[];
  // info 当前文件夹 ID（null 表示根目录）
  currentFolderId: string | null;
  // info 设置当前文件夹
  setCurrentFolderId: (folderId: string | null) => void;
  // info 保存书签
  saveBookmark: (data: WebBrowserBookmarkSaveRequest) => Promise<WebBrowserBookmarkData | null>;
  // info 删除书签
  deleteBookmark: (id: string) => Promise<boolean>;
  // info 刷新书签列表
  refresh: () => Promise<void>;
  // info 加载状态
  isLoading: boolean;
  isSaving: boolean;
  isDeleting: boolean;
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 书签列表
  const [bookmarks, setBookmarks] = useState<WebBrowserBookmarkData[]>([]);
  // info 当前文件夹
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);

  // info 列表操作状态
  const listOp = useSyncOperation<WebBrowserBookmarkData[]>();
  // info 保存操作状态
  const saveOp = useSyncOperation<WebBrowserBookmarkData>();
  // info 删除操作状态
  const deleteOp = useSyncOperation<boolean>();

  // info 加载书签列表
  const refresh = useCallback(async () => {
    const result = await listOp.execute(async () => {
      const listResult = await executeWithRetry(() =>
        client.listWebBrowserBookmarks(currentFolderId),
      );
      setBookmarks(listResult.bookmarks);
      return listResult.bookmarks;
    });
    if (result.data) {
      setBookmarks(result.data);
    }
  }, [client, currentFolderId, executeWithRetry, listOp]);

  // info 初始加载
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 保存书签
  const saveBookmark = useCallback(
    async (data: WebBrowserBookmarkSaveRequest): Promise<WebBrowserBookmarkData | null> => {
      const result = await saveOp.execute(async () => {
        const saveResult = await executeWithRetry(() =>
          client.saveWebBrowserBookmark(data),
        );
        return saveResult.bookmark;
      });
      // info 刷新列表
      await refresh();
      return result.data ?? null;
    },
    [client, executeWithRetry, saveOp, refresh],
  );

  // info 删除书签
  const deleteBookmark = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await deleteOp.execute(async () => {
        const deleteResult = await executeWithRetry(() =>
          client.deleteWebBrowserBookmark(id),
        );
        return deleteResult.deleted;
      });
      // info 刷新列表
      await refresh();
      return result.data ?? false;
    },
    [client, executeWithRetry, deleteOp, refresh],
  );

  return {
    bookmarks,
    currentFolderId,
    setCurrentFolderId,
    saveBookmark,
    deleteBookmark,
    refresh,
    isLoading: listOp.isLoading,
    isSaving: saveOp.isLoading,
    isDeleting: deleteOp.isLoading,
    error: listOp.error?.message ?? saveOp.error?.message ?? deleteOp.error?.message ?? null,
  };
}