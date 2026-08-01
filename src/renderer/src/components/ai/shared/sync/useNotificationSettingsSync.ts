// info Notification 通知设置同步专用 Hook
// info 封装通知设置的保存、加载、重置的完整同步流程，含校验和状态反馈

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient, NotificationSettingsData } from './apiClient';

// info Notification 通知设置同步 Hook
export function useNotificationSettingsSync(
  // info API 客户端
  client: SyncApiClient,
): {
  // info 通知设置
  settings: NotificationSettingsData | null;
  // info 保存设置
  saveSettings: (data: Partial<NotificationSettingsData>) => Promise<NotificationSettingsData | null>;
  // info 重置设置
  resetSettings: () => Promise<NotificationSettingsData | null>;
  // info 刷新设置
  refresh: () => Promise<void>;
  // info 是否正在加载
  isLoading: boolean;
  // info 是否正在保存
  isSaving: boolean;
  // info 是否正在重置
  isResetting: boolean;
  // info 操作错误
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 加载操作
  const loadOp = useSyncOperation<NotificationSettingsData>();
  // info 保存操作
  const saveOp = useSyncOperation<NotificationSettingsData>();
  // info 重置操作
  const resetOp = useSyncOperation<NotificationSettingsData>();

  // info 使用 ref 避免回调引用变化导致刷新循环
  const loadOpRef = useRef(loadOp.execute);
  loadOpRef.current = loadOp.execute;
  const saveOpRef = useRef(saveOp.execute);
  saveOpRef.current = saveOp.execute;
  const resetOpRef = useRef(resetOp.execute);
  resetOpRef.current = resetOp.execute;

  // info 刷新设置
  const refresh = useCallback(async () => {
    await loadOpRef.current(
      async () => {
        const response = await executeWithRetry(async () => {
          return await client.loadNotificationSettings();
        });
        return response.settings;
      },
      { silent: true },
    );
  }, [client, executeWithRetry]);

  // info 初始加载
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 保存设置
  const saveSettings = useCallback(
    async (data: Partial<NotificationSettingsData>): Promise<NotificationSettingsData | null> => {
      const result = await saveOpRef.current(
        async () => {
          const response = await executeWithRetry(async () => {
            return await client.saveNotificationSettings(data);
          });
          await refresh();
          return response.settings;
        },
        {
          successMessage: '通知设置已保存',
          errorMessagePrefix: '保存通知设置失败',
        },
      );

      return result.state === 'success' ? result.data ?? null : null;
    },
    [client, saveOpRef, refresh, executeWithRetry],
  );

  // info 重置设置
  const resetSettings = useCallback(async (): Promise<NotificationSettingsData | null> => {
    const result = await resetOpRef.current(
      async () => {
        const response = await executeWithRetry(async () => {
          return await client.resetNotificationSettings();
        });
        await refresh();
        return response.settings;
      },
      {
        successMessage: '通知设置已重置为默认值',
        errorMessagePrefix: '重置通知设置失败',
      },
    );

    return result.state === 'success' ? result.data ?? null : null;
  }, [client, resetOpRef, refresh, executeWithRetry]);

  return useMemo(
    () => ({
      settings: loadOp.data ?? null,
      saveSettings,
      resetSettings,
      refresh,
      isLoading: loadOp.state === 'loading',
      isSaving: saveOp.state === 'loading',
      isResetting: resetOp.state === 'loading',
      error:
        loadOp.error?.message ??
        saveOp.error?.message ??
        resetOp.error?.message ??
        null,
    }),
    [
      loadOp, saveOp, resetOp,
      saveSettings, resetSettings, refresh,
    ],
  );
}