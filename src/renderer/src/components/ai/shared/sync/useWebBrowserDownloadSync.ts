// info Web Browser 下载历史同步专用 Hook
// info 封装下载历史记录、查询、删除的完整同步流程，含校验、冲突检测和状态反馈

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient, WebBrowserDownloadEntryData } from './apiClient';

// info 下载状态过滤类型
type DownloadStatusFilter = 'completed' | 'failed' | 'cancelled' | 'in_progress';

// info Web Browser 下载历史同步 Hook
export function useWebBrowserDownloadSync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info 下载记录列表
  entries: WebBrowserDownloadEntryData[];
  // info 总数
  total: number;
  // info 当前过滤状态
  statusFilter: DownloadStatusFilter | undefined;
  // info 设置过滤状态
  setStatusFilter: (status: DownloadStatusFilter | undefined) => void;
  // info 搜索关键词
  searchQuery: string;
  // info 设置搜索关键词
  setSearchQuery: (query: string) => void;
  // info 记录下载
  recordDownload: (data: {
    url: string;
    filename: string;
    fileSize?: number;
    mimeType?: string;
    savePath?: string;
    status?: DownloadStatusFilter;
    progress?: number;
    sourceUrl?: string;
  }) => Promise<WebBrowserDownloadEntryData | null>;
  // info 删除下载记录
  deleteDownload: (id?: string, clearAll?: boolean) => Promise<boolean>;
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

  // info 下载记录列表
  const [entries, setEntries] = useState<WebBrowserDownloadEntryData[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<DownloadStatusFilter | undefined>();
  const [searchQuery, setSearchQuery] = useState('');

  // info 列表操作状态
  const listOp = useSyncOperation<WebBrowserDownloadEntryData[]>();
  // info 保存操作状态
  const saveOp = useSyncOperation<WebBrowserDownloadEntryData>();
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
          return await client.queryWebBrowserDownloads({
            query: searchQuery || undefined,
            status: statusFilter,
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
  }, [client, searchQuery, statusFilter, executeWithRetry]);

  // info 初始加载和过滤变化时刷新
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 记录下载
  const recordDownload = useCallback(
    async (data: {
      url: string;
      filename: string;
      fileSize?: number;
      mimeType?: string;
      savePath?: string;
      status?: DownloadStatusFilter;
      progress?: number;
      sourceUrl?: string;
    }): Promise<WebBrowserDownloadEntryData | null> => {
      const result = await saveOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.saveWebBrowserDownload(data);
          });
          await refresh();
          return response.entry;
        },
        {
          successMessage: '下载记录已保存',
          errorMessagePrefix: '保存下载记录失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, saveOpRef, refresh, executeWithRetry],
  );

  // info 删除下载记录
  const deleteDownload = useCallback(
    async (id?: string, clearAll?: boolean): Promise<boolean> => {
      const result = await deleteOpRef.current(
        async () => {
          await executeWithRetry(async () => {
            await client.deleteWebBrowserDownload(id, clearAll);
          });
          await refresh();
          return true;
        },
        {
          successMessage: clearAll ? '下载历史已清空' : '下载记录已删除',
          errorMessagePrefix: clearAll ? '清空下载历史失败' : '删除下载记录失败',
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
      statusFilter,
      setStatusFilter,
      searchQuery,
      setSearchQuery,
      recordDownload,
      deleteDownload,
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
      entries, total, statusFilter, searchQuery,
      recordDownload, deleteDownload, refresh,
      listOp, saveOp, deleteOp,
    ],
  );
}