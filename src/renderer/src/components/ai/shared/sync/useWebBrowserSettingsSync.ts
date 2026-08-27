// info Web Browser 设置同步 Hook
// info 封装浏览器设置的加载、保存和重置功能

import { useState, useCallback, useEffect } from 'react';
import {
  SyncApiClient,
  WebBrowserSettingsData,
  WebBrowserSettingsSaveRequest,
} from './apiClient';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';

// info 默认设置
const DEFAULT_SETTINGS: WebBrowserSettingsData = {
  id: 'default',
  zoomFactor: 1.0,
  spellCheckEnabled: true,
  openLinkExternal: false,
  javascriptEnabled: true,
  imagesEnabled: true,
  searchEngine: 'https://www.google.com/search?q=',
  homepage: '',
  networkFilterEnabled: false,
  allowedDomains: [],
  deniedDomains: [],
  updatedAt: 0,
};

// info 设置同步 Hook
export function useWebBrowserSettingsSync(
  client: SyncApiClient,
): {
  // info 当前设置
  settings: WebBrowserSettingsData;
  // info 保存设置
  saveSettings: (data: WebBrowserSettingsSaveRequest) => Promise<WebBrowserSettingsData | null>;
  // info 重置为默认设置
  resetSettings: () => Promise<WebBrowserSettingsData | null>;
  // info 刷新设置
  refresh: () => Promise<void>;
  // info 加载状态
  isLoading: boolean;
  isSaving: boolean;
  isResetting: boolean;
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 当前设置
  const [settings, setSettings] = useState<WebBrowserSettingsData>(DEFAULT_SETTINGS);

  // info 加载操作状态
  const loadOp = useSyncOperation<WebBrowserSettingsData>();
  // info 保存操作状态
  const saveOp = useSyncOperation<WebBrowserSettingsData>();
  // info 重置操作状态
  const resetOp = useSyncOperation<WebBrowserSettingsData>();

  // info 加载设置
  const refresh = useCallback(async () => {
    const result = await loadOp.execute(async () => {
      const loadResult = await executeWithRetry(() =>
        client.loadWebBrowserSettings(),
      );
      setSettings(loadResult.settings);
      return loadResult.settings;
    });
    if (result.data) {
      setSettings(result.data);
    }
  }, [client, executeWithRetry, loadOp]);

  // info 初始加载
  useEffect(() => {
    refresh();
  }, [refresh]);

  // info 保存设置
  const saveSettings = useCallback(
    async (data: WebBrowserSettingsSaveRequest): Promise<WebBrowserSettingsData | null> => {
      const result = await saveOp.execute(async () => {
        const saveResult = await executeWithRetry(() =>
          client.saveWebBrowserSettings(data),
        );
        setSettings(saveResult.settings);
        return saveResult.settings;
      });
      return result.data ?? null;
    },
    [client, executeWithRetry, saveOp],
  );

  // info 重置设置
  const resetSettings = useCallback(async (): Promise<WebBrowserSettingsData | null> => {
    const result = await resetOp.execute(async () => {
      const resetResult = await executeWithRetry(() =>
        client.resetWebBrowserSettings(),
      );
      setSettings(resetResult.settings);
      return resetResult.settings;
    });
    return result.data ?? null;
  }, [client, executeWithRetry, resetOp]);

  return {
    settings,
    saveSettings,
    resetSettings,
    refresh,
    isLoading: loadOp.isLoading,
    isSaving: saveOp.isLoading,
    isResetting: resetOp.isLoading,
    error: loadOp.error?.message ?? saveOp.error?.message ?? resetOp.error?.message ?? null,
  };
}