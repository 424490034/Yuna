// info Web Browser Cookie 权限同步专用 Hook
// info 封装 Cookie 权限 CRUD 的完整同步流程，含校验、冲突检测和状态反馈

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient, WebBrowserCookieEntryData } from './apiClient';

// info Cookie 权限过滤类型
type CookiePermissionFilter = 'allow' | 'block' | 'session_only';

// info Web Browser Cookie 权限同步 Hook
export function useWebBrowserCookieSync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info Cookie 权限列表
  entries: WebBrowserCookieEntryData[];
  // info 总数
  total: number;
  // info 当前过滤权限
  permissionFilter: CookiePermissionFilter | undefined;
  // info 设置过滤权限
  setPermissionFilter: (permission: CookiePermissionFilter | undefined) => void;
  // info 搜索关键词
  searchQuery: string;
  // info 设置搜索关键词
  setSearchQuery: (query: string) => void;
  // info 保存 Cookie 权限（创建或更新）
  saveCookie: (data: {
    id?: string;
    domain: string;
    permission: CookiePermissionFilter;
  }) => Promise<WebBrowserCookieEntryData | null>;
  // info 删除 Cookie 权限
  deleteCookie: (id: string) => Promise<boolean>;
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

  // info Cookie 权限列表
  const [entries, setEntries] = useState<WebBrowserCookieEntryData[]>([]);
  const [total, setTotal] = useState(0);
  const [permissionFilter, setPermissionFilter] = useState<CookiePermissionFilter | undefined>();
  const [searchQuery, setSearchQuery] = useState('');

  // info 列表操作状态
  const listOp = useSyncOperation<WebBrowserCookieEntryData[]>();
  // info 保存操作状态
  const saveOp = useSyncOperation<WebBrowserCookieEntryData>();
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
          return await client.listWebBrowserCookies(
            searchQuery || undefined,
            permissionFilter,
          );
        });
        return response.entries;
      },
      { silent: true },
    );

    if (result.state === 'success' && result.data) {
      setEntries(result.data);
      setTotal(result.data.length);
    }
  }, [client, searchQuery, permissionFilter, executeWithRetry]);

  // info 初始加载和过滤变化时刷新
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 保存 Cookie 权限
  const saveCookie = useCallback(
    async (data: {
      id?: string;
      domain: string;
      permission: CookiePermissionFilter;
    }): Promise<WebBrowserCookieEntryData | null> => {
      const result = await saveOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.saveWebBrowserCookie(data);
          });
          await refresh();
          return response.entry;
        },
        {
          successMessage: data.id ? 'Cookie 权限已更新' : 'Cookie 权限已创建',
          errorMessagePrefix: '保存 Cookie 权限失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, saveOpRef, refresh, executeWithRetry],
  );

  // info 删除 Cookie 权限
  const deleteCookie = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await deleteOpRef.current(
        async () => {
          await executeWithRetry(async () => {
            await client.deleteWebBrowserCookie(id);
          });
          await refresh();
          return true;
        },
        {
          successMessage: 'Cookie 权限已删除',
          errorMessagePrefix: '删除 Cookie 权限失败',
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
      permissionFilter,
      setPermissionFilter,
      searchQuery,
      setSearchQuery,
      saveCookie,
      deleteCookie,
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
      entries, total, permissionFilter, searchQuery,
      saveCookie, deleteCookie, refresh,
      listOp, saveOp, deleteOp,
    ],
  );
}