// info Web Browser 标签页同步专用 Hook
// info 封装标签页 CRUD 的完整同步流程，含校验、冲突检测和状态反馈

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient, WebBrowserTabData } from './apiClient';

// info Web Browser 标签页同步 Hook
export function useWebBrowserSync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info 标签页列表
  tabs: WebBrowserTabData[];
  // info 是否只显示固定标签页
  pinnedOnly: boolean;
  // info 设置固定标签页过滤
  setPinnedOnly: (pinnedOnly: boolean) => void;
  // info 保存标签页（创建或更新）
  saveTab: (tab: {
    id?: string;
    url: string;
    title: string;
    favicon?: string;
    position?: number;
    pinned?: boolean;
    muted?: boolean;
  }) => Promise<WebBrowserTabData | null>;
  // info 删除标签页
  deleteTab: (id: string) => Promise<boolean>;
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

  // info 标签页列表
  const [tabs, setTabs] = useState<WebBrowserTabData[]>([]);
  const [pinnedOnly, setPinnedOnly] = useState(false);

  // info 列表操作状态
  const listOp = useSyncOperation<WebBrowserTabData[]>();
  // info 保存操作状态
  const saveOp = useSyncOperation<WebBrowserTabData>();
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
          return await client.listWebBrowserTabs(pinnedOnly || undefined);
        });
        return response.tabs;
      },
      { silent: true },
    );

    if (result.state === 'success' && result.data) {
      setTabs(result.data);
    }
  }, [client, pinnedOnly, executeWithRetry]);

  // info 初始加载和过滤变化时刷新
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 保存标签页
  const saveTab = useCallback(
    async (tab: {
      id?: string;
      url: string;
      title: string;
      favicon?: string;
      position?: number;
      pinned?: boolean;
      muted?: boolean;
    }): Promise<WebBrowserTabData | null> => {
      const result = await saveOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.saveWebBrowserTab(tab);
          });
          await refresh();
          return response.tab;
        },
        {
          successMessage: tab.id ? '标签页已更新' : '标签页已创建',
          errorMessagePrefix: '保存失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, saveOpRef, refresh, executeWithRetry],
  );

  // info 删除标签页
  const deleteTab = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await deleteOpRef.current(
        async () => {
          await executeWithRetry(async () => {
            await client.deleteWebBrowserTab(id);
          });
          await refresh();
          return true;
        },
        {
          successMessage: '标签页已删除',
          errorMessagePrefix: '删除失败',
        },
      );

      return result.state === 'success' ? true : false;
    },
    [client, deleteOpRef, refresh, executeWithRetry],
  );

  return useMemo(
    () => ({
      tabs,
      pinnedOnly,
      setPinnedOnly,
      saveTab,
      deleteTab,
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
      tabs, pinnedOnly, saveTab, deleteTab, refresh,
      listOp, saveOp, deleteOp,
    ],
  );
}