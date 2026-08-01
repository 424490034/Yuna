// info 工具栏配置同步专用 Hook
// info 封装工具栏配置保存/加载的完整同步流程，含校验和状态反馈

import { useCallback, useMemo, useRef } from 'react';
import { toolbarConfigSchema, validateData } from './validation';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import { SyncApiClient } from './apiClient';
import { syncEventBus, SyncEventType } from './syncEventBus';

// info 工具栏配置同步 Hook
export function useToolbarConfigSync(
  // info 话题 ID
  topicId: string,
  // info API 客户端
  client: SyncApiClient,
): {
  // info 固定工具 ID 列表
  pinnedIds: string[];
  // info 设置固定工具
  setPinnedIds: (ids: string[]) => void;
  // info 保存配置
  saveConfig: (pinnedIds: string[]) => Promise<boolean>;
  // info 加载配置
  loadConfig: () => Promise<string[]>;
  // info 切换固定状态
  togglePin: (toolId: string) => Promise<boolean>;
  // info 是否正在保存
  isSaving: boolean;
  // info 是否正在加载
  isLoading: boolean;
  // info 操作错误
  error: string | null;
} {
  const { executeWithRetry } = useRetry();

  // info 保存操作状态
  const saveOp = useSyncOperation<boolean>();
  // info 加载操作状态
  const loadOp = useSyncOperation<string[]>();

  // info 当前固定列表（使用 ref 避免闭包陈旧问题）
  const pinnedIdsRef = useRef<string[]>([]);

  // info 保存配置
  const saveConfig = useCallback(
    async (pinnedIds: string[]): Promise<boolean> => {
      // info 校验配置数据
      const validation = validateData(
        { topicId, pinnedIds },
        toolbarConfigSchema,
      );
      if (!validation.valid) {
        return false;
      }

      const result = await saveOp.execute(
        async () => {
          await executeWithRetry(async () => {
            await client.saveToolbarConfig({ topicId, pinnedIds });
          });
          pinnedIdsRef.current = pinnedIds;
          syncEventBus.emit(SyncEventType.TOOLBAR_CONFIG_SYNCED, {
            topicId,
            pinnedIds,
          });
          return true;
        },
        {
          successMessage: '工具栏配置已保存',
          errorMessagePrefix: '工具栏配置保存失败',
        },
      );

      return result.state === 'success';
    },
    [topicId, client, saveOp, executeWithRetry],
  );

  // info 加载配置
  const loadConfig = useCallback(async (): Promise<string[]> => {
    const result = await loadOp.execute(
      async () => {
        const response = await executeWithRetry(async () => {
          return await client.loadToolbarConfig(topicId);
        });
        pinnedIdsRef.current = response.pinnedIds;
        return response.pinnedIds;
      },
      { silent: true },
    );

    return result.state === 'success' ? result.data ?? [] : [];
  }, [topicId, client, loadOp, executeWithRetry]);

  // info 设置固定 ID 列表
  const setPinnedIds = useCallback((ids: string[]) => {
    pinnedIdsRef.current = ids;
  }, []);

  // info 切换固定状态
  const togglePin = useCallback(
    async (toolId: string): Promise<boolean> => {
      const currentIds = [...pinnedIdsRef.current];
      let newIds: string[];

      if (currentIds.includes(toolId)) {
        // info 取消固定
        newIds = currentIds.filter((id) => id !== toolId);
      } else {
        // info 添加固定
        newIds = [...currentIds, toolId];
      }

      return await saveConfig(newIds);
    },
    [saveConfig],
  );

  return useMemo(
    () => ({
      pinnedIds: [],
      setPinnedIds,
      saveConfig,
      loadConfig,
      togglePin,
      isSaving: saveOp.state === 'loading',
      isLoading: loadOp.state === 'loading',
      error:
        saveOp.error?.message ??
        loadOp.error?.message ??
        null,
    }),
    [setPinnedIds, saveConfig, loadConfig, togglePin, saveOp, loadOp],
  );
}