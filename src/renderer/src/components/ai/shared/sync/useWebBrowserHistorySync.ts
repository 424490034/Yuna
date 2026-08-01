// info Web Browser 浏览历史同步 Hook
// info 封装浏览历史记录、查询、搜索和清理功能

import { useState, useCallback, useEffect } from 'react';
import {
  SyncApiClient,
  WebBrowserHistoryEntryData,
  WebBrowserHistorySaveRequest,
} from './apiClient';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';

// info 浏览历史同步 Hook
export function useWebBrowserHistorySync(
  client: SyncApiClient,
): {
  // info 历史记录列表
  entries: WebBrowserHistoryEntryData[];
  // info 总数
  total: number;
  // info 搜索关键词
  searchQuery: string;
  // info 设置搜索关键词
  setSearchQuery: (query: string) => void;
  // info 记录浏览历史
  recordHistory: (data: WebBrowserHistorySaveRequest) => Promise<WebBrowserHistoryEntryData | null>;
  // info 删除单条历史
  deleteEntry: (id: string) => Promise<boolean>;
  // info 清空所有历史
  clearAll: () => Promise<boolean>;
  // info 刷新历史列表
  refresh: () => Promise<void>;
  // info 加载状态
  isLoading: boolean;
  isRecording: boolean;
  isDeleting: boolean;
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 历史记录
  const [entries, setEntries] = useState<WebBrowserHistoryEntryData[]>([]);
  const [total, setTotal] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');

  // info 列表操作状态
  const listOp = useSyncOperation<WebBrowserHistoryEntryData[]>();
  // info 记录操作状态
  const recordOp = useSyncOperation<WebBrowserHistoryEntryData>();
  // info 删除操作状态
  const deleteOp = useSyncOperation<boolean>();

  // info 加载历史记录
  const refresh = useCallback(async () => {
    const result = await listOp.execute(async () => {
      const queryResult = await executeWithRetry(() =>
        client.queryWebBrowserHistory({
          query: searchQuery || undefined,
          limit: 50,
        }),
      );
      setEntries(queryResult.entries);
      setTotal(queryResult.total);
      return queryResult.entries;
    });
    if (result.data) {
      setEntries(result.data);
    }
  }, [client, searchQuery, executeWithRetry, listOp]);

  // info 初始加载和搜索
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 记录浏览历史
  const recordHistory = useCallback(
    async (data: WebBrowserHistorySaveRequest): Promise<WebBrowserHistoryEntryData | null> => {
      const result = await recordOp.execute(async () => {
        const saveResult = await executeWithRetry(() =>
          client.saveWebBrowserHistory(data),
        );
        return saveResult.entry;
      });
      return result.data ?? null;
    },
    [client, executeWithRetry, recordOp],
  );

  // info 删除单条历史
  const deleteEntry = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await deleteOp.execute(async () => {
        const deleteResult = await executeWithRetry(() =>
          client.deleteWebBrowserHistory(id, false),
        );
        return deleteResult.deleted;
      });
      // info 刷新列表
      await refresh();
      return result.data ?? false;
    },
    [client, executeWithRetry, deleteOp, refresh],
  );

  // info 清空所有历史
  const clearAll = useCallback(async (): Promise<boolean> => {
    const result = await deleteOp.execute(async () => {
      const deleteResult = await executeWithRetry(() =>
        client.deleteWebBrowserHistory(undefined, true),
      );
      setEntries([]);
      setTotal(0);
      return deleteResult.deleted;
    });
    return result.data ?? false;
  }, [client, executeWithRetry, deleteOp]);

  return {
    entries,
    total,
    searchQuery,
    setSearchQuery,
    recordHistory,
    deleteEntry,
    clearAll,
    refresh,
    isLoading: listOp.isLoading,
    isRecording: recordOp.isLoading,
    isDeleting: deleteOp.isLoading,
    error: listOp.error?.message ?? recordOp.error?.message ?? deleteOp.error?.message ?? null,
  };
}