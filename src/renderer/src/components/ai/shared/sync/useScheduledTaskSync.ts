// info 定时任务管理同步 Hook
// info 封装定时任务的列表、创建、更新、删除、切换、触发等同步操作

import { useState, useCallback } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import type { SyncApiClient, ScheduledTaskData, ScheduledTaskSaveRequest } from './apiClient';

export function useScheduledTaskSync(client: SyncApiClient) {
  // info 任务列表
  const [tasks, setTasks] = useState<ScheduledTaskData[]>([]);

  // info 列表操作
  const listOp = useSyncOperation<ScheduledTaskData[]>();
  // info 保存操作
  const saveOp = useSyncOperation<ScheduledTaskData>();
  // info 删除操作
  const deleteOp = useSyncOperation<{ ok: boolean }>();
  // info 触发操作
  const triggerOp = useSyncOperation<{ ok: boolean }>();

  // info 加载任务列表
  const refresh = useCallback(async () => {
    const result = await listOp.execute(async () => {
      const response = await client.listScheduledTasks();
      const data = Array.isArray(response.data) ? response.data : [];
      setTasks(data);
      return data;
    });
    return result;
  }, [client, listOp]);

  // info 创建任务
  const createTask = useCallback(
    async (data: ScheduledTaskSaveRequest) => {
      const result = await saveOp.execute(async () => {
        const response = await client.createScheduledTask(data);
        const created = response.data;
        setTasks((prev) => [...prev, created]);
        return created;
      });
      return result;
    },
    [client, saveOp],
  );

  // info 更新任务
  const updateTask = useCallback(
    async (id: string, patch: Partial<ScheduledTaskData>) => {
      const result = await saveOp.execute(async () => {
        await client.updateScheduledTask({ id, patch });
        setTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        );
        return { ...patch, id } as ScheduledTaskData;
      });
      return result;
    },
    [client, saveOp],
  );

  // info 删除任务
  const deleteTask = useCallback(
    async (id: string) => {
      const result = await deleteOp.execute(async () => {
        const response = await client.deleteScheduledTask(id);
        setTasks((prev) => prev.filter((t) => t.id !== id));
        return response.data;
      });
      return result;
    },
    [client, deleteOp],
  );

  // info 切换任务启用状态
  const toggleTask = useCallback(
    async (id: string, enabled: boolean) => {
      const result = await saveOp.execute(async () => {
        await client.toggleScheduledTask(id, enabled);
        setTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, enabled } : t)),
        );
        return { enabled } as ScheduledTaskData;
      });
      return result;
    },
    [client, saveOp],
  );

  // info 立即触发任务
  const triggerTask = useCallback(
    async (id: string) => {
      const result = await triggerOp.execute(async () => {
        const response = await client.triggerScheduledTask(id);
        return response.data;
      });
      return result;
    },
    [client, triggerOp],
  );

  // info 带重试的刷新
  const { executeWithRetry } = useRetry();

  // info 重试刷新
  const retry = useCallback(async () => {
    return executeWithRetry(refresh, { maxRetries: 3 });
  }, [executeWithRetry, refresh]);

  return {
    tasks,
    createTask,
    updateTask,
    deleteTask,
    toggleTask,
    triggerTask,
    refresh,
    retry,
    isLoading: listOp.state === 'loading',
    isSaving: saveOp.state === 'loading',
    isDeleting: deleteOp.state === 'loading',
    isTriggering: triggerOp.state === 'loading',
    error: listOp.error?.message || saveOp.error?.message || deleteOp.error?.message || triggerOp.error?.message || null,
  };
}