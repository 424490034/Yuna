// info Web Browser 会话同步专用 Hook
// info 封装会话 CRUD 的完整同步流程，含校验、冲突检测和状态反馈

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient, WebBrowserSessionData, WebBrowserSessionTabSnapshot } from './apiClient';

// info Web Browser 会话同步 Hook
export function useWebBrowserSessionSync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info 会话列表
  sessions: WebBrowserSessionData[];
  // info 保存会话（创建或更新）
  saveSession: (data: {
    id?: string;
    name: string;
    tabs: WebBrowserSessionTabSnapshot[];
  }) => Promise<WebBrowserSessionData | null>;
  // info 加载会话
  loadSession: (id: string) => Promise<WebBrowserSessionData | null>;
  // info 删除会话
  deleteSession: (id: string) => Promise<boolean>;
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

  // info 会话列表
  const [sessions, setSessions] = useState<WebBrowserSessionData[]>([]);

  // info 列表操作状态
  const listOp = useSyncOperation<WebBrowserSessionData[]>();
  // info 保存操作状态
  const saveOp = useSyncOperation<WebBrowserSessionData>();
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
          return await client.listWebBrowserSessions();
        });
        return response.sessions;
      },
      { silent: true },
    );

    if (result.state === 'success' && result.data) {
      setSessions(result.data);
    }
  }, [client, executeWithRetry]);

  // info 初始加载时刷新
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 保存会话
  const saveSession = useCallback(
    async (data: {
      id?: string;
      name: string;
      tabs: WebBrowserSessionTabSnapshot[];
    }): Promise<WebBrowserSessionData | null> => {
      const result = await saveOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.saveWebBrowserSession(data);
          });
          await refresh();
          return response.session;
        },
        {
          successMessage: data.id ? '会话已更新' : '会话已创建',
          errorMessagePrefix: '保存会话失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, saveOpRef, refresh, executeWithRetry],
  );

  // info 加载会话
  const loadSession = useCallback(
    async (id: string): Promise<WebBrowserSessionData | null> => {
      const result = await saveOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.loadWebBrowserSession(id);
          });
          return response.session;
        },
        {
          silent: true,
          errorMessagePrefix: '加载会话失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, saveOpRef, executeWithRetry],
  );

  // info 删除会话
  const deleteSession = useCallback(
    async (id: string): Promise<boolean> => {
      const result = await deleteOpRef.current(
        async () => {
          await executeWithRetry(async () => {
            await client.deleteWebBrowserSession(id);
          });
          await refresh();
          return true;
        },
        {
          successMessage: '会话已删除',
          errorMessagePrefix: '删除会话失败',
        },
      );

      return result.state === 'success' ? true : false;
    },
    [client, deleteOpRef, refresh, executeWithRetry],
  );

  return useMemo(
    () => ({
      sessions,
      saveSession,
      loadSession,
      deleteSession,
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
      sessions, saveSession, loadSession, deleteSession, refresh,
      listOp, saveOp, deleteOp,
    ],
  );
}