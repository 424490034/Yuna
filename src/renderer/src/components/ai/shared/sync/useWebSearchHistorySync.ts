// info Web Search 搜索历史同步专用 Hook
// info 封装搜索历史记录、查询、删除的完整同步流程，含校验和状态反馈

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient, WebSearchHistoryEntryData } from './apiClient';

// info Web Search 搜索历史同步 Hook
export function useWebSearchHistorySync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info 搜索历史列表
  entries: WebSearchHistoryEntryData[];
  // info 总数
  total: number;
  // info 搜索关键词
  searchQuery: string;
  // info 设置搜索关键词
  setSearchQuery: (query: string) => void;
  // info 记录搜索
  recordSearch: (data: {
    query: string;
    providerId?: string;
    resultCount?: number;
    status?: 'completed' | 'failed' | 'timeout';
    durationMs?: number;
    topicId?: string;
  }) => Promise<WebSearchHistoryEntryData | null>;
  // info 删除搜索记录
  deleteSearch: (id?: string, clearAll?: boolean) => Promise<boolean>;
  // info 刷新列表
  refresh: () => Promise<void>;
  // info 是否正在加载
  isLoading: boolean;
  // info 是否正在保存
  isSaving: boolean;
  // info 是否正在删除
  isDeleting: boolean;
  // info 操作错误
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 搜索历史
  const [entries, setEntries] = useState<WebSearchHistoryEntryData[]>([]);
  const [total, setTotal] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');

  // info 列表操作状态
  const listOp = useSyncOperation<WebSearchHistoryEntryData[]>();
  // info 保存操作状态
  const saveOp = useSyncOperation<WebSearchHistoryEntryData>();
  // info 删除操作状态
  const deleteOp = useSyncOperation<boolean>();

  // info 使用 ref 避免回调引用变化导致刷新循环
  const listOpRef = useRef(listOp.execute);
  listOpRef.current = listOp.execute;
  const saveOpRef = useRef(saveOp.execute);
  saveOpRef.current = saveOp.execute;
  const deleteOpRef = useRef(deleteOp.execute);
  deleteOpRef.current = deleteOp.execute;

  // info 刷新列表
  const refresh = useCallback(async () => {
    const result = await listOpRef.current(
      async () => {
        const response = await executeWithRetry(async () => {
          return await client.queryWebSearchHistory({
            query: searchQuery || undefined,
          });
        });
        return response.entries;
      },
      { silent: true },
    );

    if (result.state === 'success' && result.data) {
      setEntries(result.data);
      setTotal(result.data.length);
    }
  }, [client, searchQuery, executeWithRetry]);

  // info 初始加载和搜索变化时刷新
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 记录搜索
  const recordSearch = useCallback(
    async (data: {
      query: string;
      providerId?: string;
      resultCount?: number;
      status?: 'completed' | 'failed' | 'timeout';
      durationMs?: number;
      topicId?: string;
    }): Promise<WebSearchHistoryEntryData | null> => {
      const result = await saveOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.saveWebSearchHistory(data);
          });
          await refresh();
          return response.entry;
        },
        {
          successMessage: '搜索历史已保存',
          errorMessagePrefix: '保存搜索历史失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, saveOpRef, refresh, executeWithRetry],
  );

  // info 删除搜索记录
  const deleteSearch = useCallback(
    async (id?: string, clearAll?: boolean): Promise<boolean> => {
      const result = await deleteOpRef.current(
        async () => {
          await executeWithRetry(async () => {
            await client.deleteWebSearchHistory(id, clearAll);
          });
          await refresh();
          return true;
        },
        {
          successMessage: clearAll ? '搜索历史已清空' : '搜索记录已删除',
          errorMessagePrefix: clearAll ? '清空搜索历史失败' : '删除搜索记录失败',
        },
      );

      return result.state === 'success' ? true : false;
    },
    [client, deleteOpRef, refresh, executeWithRetry],
  );

  return useMemo(
    () => ({
      entries,
      total,
      searchQuery,
      setSearchQuery,
      recordSearch,
      deleteSearch,
      refresh,
      isLoading: listOp.state === 'loading',
      isSaving: saveOp.state === 'loading',
      isDeleting: deleteOp.state === 'loading',
      error:
        listOp.error?.message ??
        saveOp.error?.message ??
        deleteOp.error?.message ??
        null,
    }),
    [
      entries, total, searchQuery,
      recordSearch, deleteSearch, refresh,
      listOp, saveOp, deleteOp,
    ],
  );
}