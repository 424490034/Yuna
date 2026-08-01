// info 统一同步编排器 Hook
// info 将草稿、历史、工具栏、消息编辑等多个同步域组合为一个统一入口
// info 提供全局同步状态、冲突检测、离线队列和批量操作

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { SyncApiClient, SyncApiConfig } from './apiClient';
import { useDraftSync } from './useDraftSync';
import { useInputHistorySync } from './useInputHistorySync';
import { useToolbarConfigSync } from './useToolbarConfigSync';
import { useMessageEditSync } from './useMessageEditSync';
import { useOfflineQueue } from './useOfflineQueue';
import { syncEventBus, SyncEventType } from './syncEventBus';
import { ApiResponse, SyncOperationState } from './types';

// info 统一编排器配置
export interface SyncOrchestratorConfig {
  // info 话题 ID（用于草稿、历史、工具栏作用域）
  topicId: string;
  // info API 请求函数
  requestFn: <T>(url: string, body?: unknown) => Promise<ApiResponse<T>>;
  // info API 客户端配置
  apiConfig?: SyncApiConfig;
  // info 是否启用离线队列
  enableOfflineQueue?: boolean;
  // info 是否自动恢复离线队列
  autoReplayOffline?: boolean;
}

// info 统一编排器返回值
export interface SyncOrchestratorState {
  // info 草稿同步
  draft: ReturnType<typeof useDraftSync>;
  // info 输入历史同步
  inputHistory: ReturnType<typeof useInputHistorySync>;
  // info 工具栏配置同步
  toolbarConfig: ReturnType<typeof useToolbarConfigSync>;
  // info 消息编辑同步
  messageEdit: ReturnType<typeof useMessageEditSync>;
  // info 离线队列
  offlineQueue: ReturnType<typeof useOfflineQueue>;
  // info 全局同步状态
  globalState: SyncOperationState;
  // info 全局错误
  globalError: string | null;
  // info 强制全量同步
  syncAll: () => Promise<void>;
  // info 清除所有缓存
  clearAll: () => void;
}

// info 统一同步编排器 Hook
export function useSyncOrchestrator(
  config: SyncOrchestratorConfig,
): SyncOrchestratorState {
  // info 创建 API 客户端
  const client = useMemo(
    () => new SyncApiClient(config.requestFn, config.apiConfig),
    [config.requestFn, config.apiConfig],
  );

  // info 领域同步 Hooks
  const draft = useDraftSync(config.topicId, client);
  const inputHistory = useInputHistorySync(config.topicId, client);
  const toolbarConfig = useToolbarConfigSync(config.topicId, client);
  const messageEdit = useMessageEditSync(client);

  // info 离线队列处理函数
  const offlineProcessFn = useCallback(
    async (_entry: { operation: string; data: unknown }) => {
      // info 离线队列回放处理（实际 API 调用由各领域 hook 负责）
    },
    [],
  );

  // info 离线队列
  const offlineQueue = useOfflineQueue(offlineProcessFn);

  // info 全局错误汇总
  const globalError = useMemo(
    () =>
      draft.saveError ??
      inputHistory.error ??
      toolbarConfig.error ??
      messageEdit.editError ??
      null,
    [draft.saveError, inputHistory.error, toolbarConfig.error, messageEdit.editError],
  );

  // info 全局状态计算
  const globalState = useMemo((): SyncOperationState => {
    const states = [
      draft.isSaving,
      draft.isLoading,
      inputHistory.isLoading || inputHistory.isRecording,
      toolbarConfig.isSaving || toolbarConfig.isLoading,
      messageEdit.isEditing,
    ];
    if (states.some(Boolean)) return SyncOperationState.LOADING;
    if (globalError) return SyncOperationState.ERROR;
    return SyncOperationState.IDLE;
  }, [draft, inputHistory, toolbarConfig, messageEdit, globalError]);

  // info 监听冲突事件并自动加入离线队列
  const conflictHandlerRef = useRef<((payload?: unknown) => void) | null>(null);

  useEffect(() => {
    const handler = (payload: unknown) => {
      const conflictData = payload as {
        key?: string;
        localValue?: unknown;
        remoteValue?: unknown;
      };
      if (config.enableOfflineQueue && conflictData.key) {
        offlineQueue.enqueue('conflict', conflictData);
      }
    };
    conflictHandlerRef.current = handler;
    return syncEventBus.subscribe(
      SyncEventType.SYNC_CONFLICT_DETECTED,
      handler,
    );
  }, [config.enableOfflineQueue, offlineQueue]);

  // info 自动恢复离线队列
  useEffect(() => {
    if (config.autoReplayOffline && offlineQueue.queue.length > 0) {
      offlineQueue.replay();
    }
  }, [config.autoReplayOffline, offlineQueue, offlineQueue.queue.length]);

  // info 强制全量同步
  const syncAll = useCallback(async () => {
    await Promise.allSettled([
      draft.saveDraft(),
      inputHistory.queryHistory(),
      toolbarConfig.loadConfig(),
    ]);
  }, [draft, inputHistory, toolbarConfig]);

  // info 清除所有缓存
  const clearAll = useCallback(() => {
    draft.removeDraft();
    offlineQueue.clear();
  }, [draft, offlineQueue]);

  return useMemo(
    () => ({
      draft,
      inputHistory,
      toolbarConfig,
      messageEdit,
      offlineQueue,
      globalState,
      globalError,
      syncAll,
      clearAll,
    }),
    [draft, inputHistory, toolbarConfig, messageEdit, offlineQueue, globalState, globalError, syncAll, clearAll],
  );
}