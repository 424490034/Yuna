import { t } from '../../../i18n';
import { useCallback, useState } from 'react';
import {
  useBatchPauseTask,
  useBatchReAddTask,
  useBatchRemoveTask,
  useBatchResumeTask,
  useBatchStopSeeding,
  useForcePauseTask,
  useMoveTasks,
  useOpenTaskFile,
  usePauseTask,
  useReAddTask,
  useRemoveTask,
  useRestartTask,
  useResumeTask,
  useStopSeeding,
} from '../../../../../apis/aria2/task';
import {
  useCheckTaskFileExists,
  useGetTaskMagnet,
  useGetTaskRequestPrefill,
  useRemoveTaskResult,
} from '../../../../../apis/aria2/query';
import { useBatchDeleteFiles } from '../../../../../apis/aria2/downloader';
import type {
  BatchReAddTaskResponse,
  BatchStopSeedingResponse,
  MoveTasksRequest,
  MoveTasksResponse,
  ReAddTaskOverrides,
} from '../../../../../apis/aria2/task';
import type {
  CheckTaskFileExistsResponse,
  GetTaskMagnetResponse,
  TaskRequestPrefill,
} from '../../../../../apis/aria2/query';

/**
 * 下载任务操作
 * 统一封装单项与批量操作，并维护操作中的任务集合
 * @returns 操作方法与状态
 */
export const useTaskActions = () => {
  // 操作中的任务
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  // 单项操作
  const [, pause] = usePauseTask({ gid: '' });
  const [, resume] = useResumeTask({ gid: '' });
  const [, restart] = useRestartTask({ gid: '' });
  const [, remove] = useRemoveTask({ gid: '' });
  const [, removeResult] = useRemoveTaskResult({ gid: '' });
  const [, forcePause] = useForcePauseTask({ gid: '' });
  // 重新下载与重新做种
  const [, reAddTask] = useReAddTask({ gid: '', mode: 'redownload' });
  // 停止做种
  const [, stopSeeding] = useStopSeeding();
  // 批量操作
  const [, batchPause] = useBatchPauseTask({ gids: [] });
  const [, batchResume] = useBatchResumeTask({ gids: [] });
  const [, batchRemove] = useBatchRemoveTask({ gids: [] });
  const [, batchReAdd] = useBatchReAddTask({ gids: [], mode: 'retry' });
  const [, batchStopSeeding] = useBatchStopSeeding({ gids: [] });
  const [, batchMove] = useMoveTasks({ gids: [], direction: 'up' });
  // 文件与磁力链接操作
  const [, checkFileExists] = useCheckTaskFileExists({ gid: '' });
  const [, getMagnet] = useGetTaskMagnet({ gid: '' });
  const [, getPrefill] = useGetTaskRequestPrefill({ gid: '' });
  const [, openFile] = useOpenTaskFile({ gid: '' });
  // 批量删除文件
  const [, batchDelete] = useBatchDeleteFiles();

  // 标记任务为处理中
  const markPending = useCallback((ids: string[], active: boolean) => {
    setPendingIds((prev) => {
      if (active) {
        return [...new Set([...prev, ...ids])];
      }
      return prev.filter((id) => !ids.includes(id));
    });
  }, []);

  // 单项暂停
  const pauseTask = useCallback(
    async (gid: string) => {
      markPending([gid], true);
      try {
        await pause({ data: { gid } });
      } finally {
        markPending([gid], false);
      }
    },
    [markPending, pause],
  );

  // 单项恢复
  const resumeTask = useCallback(
    async (gid: string) => {
      markPending([gid], true);
      try {
        await resume({ data: { gid } });
      } finally {
        markPending([gid], false);
      }
    },
    [markPending, resume],
  );

  // 单项重试
  const restartTask = useCallback(
    async (gid: string) => {
      markPending([gid], true);
      try {
        await restart({ data: { gid } });
      } finally {
        markPending([gid], false);
      }
    },
    [markPending, restart],
  );

  // 移除任务
  // 已结束任务需要清理下载结果，进行中任务直接移除
  const removeTask = useCallback(
    async (gid: string, status: string) => {
      const finished =
        status === 'complete' || status === 'error' || status === 'removed';
      markPending([gid], true);
      try {
        if (finished) {
          await removeResult({ data: { gid } });
        } else {
          await remove({ data: { gid } });
        }
      } finally {
        markPending([gid], false);
      }
    },
    [markPending, remove, removeResult],
  );

  // 强制暂停
  const forcePauseTask = useCallback(
    async (gid: string) => {
      markPending([gid], true);
      try {
        await forcePause({ data: { gid } });
      } finally {
        markPending([gid], false);
      }
    },
    [forcePause, markPending],
  );

  // 执行单任务操作并维护处理中状态
  const runSingleAction = useCallback(
    async <T,>(gid: string, action: () => Promise<T>): Promise<T> => {
      markPending([gid], true);
      try {
        return await action();
      } finally {
        markPending([gid], false);
      }
    },
    [markPending],
  );

  // 重试失败或已移除任务
  const retryTask = useCallback(
    (gid: string) =>
      runSingleAction(gid, () => reAddTask({ data: { gid, mode: 'retry' } })),
    [reAddTask, runSingleAction],
  );

  // 带覆盖参数重试任务
  const retryTaskWithParams = useCallback(
    (gid: string, overrides: ReAddTaskOverrides) =>
      runSingleAction(gid, () =>
        reAddTask({ data: { gid, mode: 'retry', overrides } }),
      ),
    [reAddTask, runSingleAction],
  );

  // 重新下载完成任务
  const redownloadTask = useCallback(
    (gid: string, overwrite = false) =>
      runSingleAction(gid, () =>
        reAddTask({ data: { gid, mode: 'redownload', overwrite } }),
      ),
    [reAddTask, runSingleAction],
  );

  // 重新做种
  const reseedTask = useCallback(
    (gid: string) =>
      runSingleAction(gid, () => reAddTask({ data: { gid, mode: 'reseed' } })),
    [reAddTask, runSingleAction],
  );

  // 停止做种
  const stopSeedingTask = useCallback(
    (gid: string) =>
      runSingleAction(gid, () => stopSeeding({ data: { gid } })),
    [runSingleAction, stopSeeding],
  );

  // 重新下载前检查目标文件是否已存在
  const checkRedownloadTarget = useCallback(
    (gid: string): Promise<CheckTaskFileExistsResponse> =>
      runSingleAction(gid, async () => {
        const response = await checkFileExists({ data: { gid } });
        return response.data;
      }),
    [checkFileExists, runSingleAction],
  );

  // 打开已完成单文件任务
  const openTaskFile = useCallback(
    (gid: string) =>
      runSingleAction(gid, async () => {
        const response = await openFile({ data: { gid } });
        return response.data;
      }),
    [openFile, runSingleAction],
  );

  // 获取任务磁力链接
  const fetchTaskMagnet = useCallback(
    (gid: string): Promise<GetTaskMagnetResponse> =>
      runSingleAction(gid, async () => {
        const response = await getMagnet({ data: { gid } });
        return response.data;
      }),
    [getMagnet, runSingleAction],
  );

  // 获取带参数重试的预填数据
  const fetchTaskPrefill = useCallback(
    (gid: string): Promise<TaskRequestPrefill> =>
      runSingleAction(gid, async () => {
        const response = await getPrefill({ data: { gid } });
        return response.data;
      }),
    [getPrefill, runSingleAction],
  );

  // 批量暂停
  const pauseTasks = useCallback(
    async (gids: string[]) => {
      markPending(gids, true);
      try {
        await batchPause({ data: { gids } });
      } finally {
        markPending(gids, false);
      }
    },
    [batchPause, markPending],
  );

  // 批量恢复
  const resumeTasks = useCallback(
    async (gids: string[]) => {
      markPending(gids, true);
      try {
        await batchResume({ data: { gids } });
      } finally {
        markPending(gids, false);
      }
    },
    [batchResume, markPending],
  );

  // 批量移除
  const removeTasks = useCallback(
    async (gids: string[]) => {
      markPending(gids, true);
      try {
        await batchRemove({ data: { gids } });
      } finally {
        markPending(gids, false);
      }
    },
    [batchRemove, markPending],
  );

  // 执行批量重新添加并返回逐项结果
  const runBatchReAdd = useCallback(
    async (
      gids: string[],
      mode: 'retry' | 'redownload' | 'reseed',
      overwrite = false,
      groupMode?: 'inherit' | 'newGroup',
    ): Promise<BatchReAddTaskResponse> => {
      const uniqueGids = [...new Set(gids)];
      markPending(uniqueGids, true);
      try {
        const response = await batchReAdd({
          data: {
            gids: uniqueGids,
            mode,
            overwrite,
            ...(groupMode ? { groupMode } : {}),
          },
        });
        return response.data;
      } finally {
        markPending(uniqueGids, false);
      }
    },
    [batchReAdd, markPending],
  );

  // 批量重试
  const retryTasks = useCallback(
    (gids: string[]) => runBatchReAdd(gids, 'retry'),
    [runBatchReAdd],
  );

  // 整批重试并新建批次
  const retryTasksAsNewGroup = useCallback(
    (gids: string[]) => runBatchReAdd(gids, 'retry', false, 'newGroup'),
    [runBatchReAdd],
  );

  // 批量重新下载
  const redownloadTasks = useCallback(
    (gids: string[], overwrite = false) =>
      runBatchReAdd(gids, 'redownload', overwrite),
    [runBatchReAdd],
  );

  // 批量重新做种
  const reseedTasks = useCallback(
    (gids: string[]) => runBatchReAdd(gids, 'reseed'),
    [runBatchReAdd],
  );

  // 批量停止做种
  const stopSeedingTasks = useCallback(
    async (gids: string[]): Promise<BatchStopSeedingResponse> => {
      const uniqueGids = [...new Set(gids)];
      markPending(uniqueGids, true);
      try {
        const response = await batchStopSeeding({ data: { gids: uniqueGids } });
        return response.data;
      } finally {
        markPending(uniqueGids, false);
      }
    },
    [batchStopSeeding, markPending],
  );

  // 执行队列移动并返回逐项结果
  const moveTasks = useCallback(
    async (
      gids: string[],
      direction: MoveTasksRequest['direction'],
    ): Promise<MoveTasksResponse> => {
      const uniqueGids = [...new Set(gids)];
      markPending(uniqueGids, true);
      try {
        const response = await batchMove({
          data: { gids: uniqueGids, direction },
        });
        return response.data;
      } finally {
        markPending(uniqueGids, false);
      }
    },
    [batchMove, markPending],
  );

  // 批量删除任务与文件
  const deleteTasks = useCallback(
    async (gids: string[], deleteFiles: boolean) => {
      markPending(gids, true);
      try {
        const response = await batchDelete({ data: { gids, deleteFiles } });
        const result = response.data;
        if (result.failedCount > 0) {
          const firstError =
            result.results.find((item) => !item.success)?.error ??
            t("Some task operations failed");
          throw new Error(firstError);
        }
        return result;
      } finally {
        markPending(gids, false);
      }
    },
    [batchDelete, markPending],
  );

  return {
    pendingIds,
    pauseTask,
    resumeTask,
    restartTask,
    retryTask,
    retryTaskWithParams,
    removeTask,
    forcePauseTask,
    redownloadTask,
    reseedTask,
    stopSeedingTask,
    checkRedownloadTarget,
    openTaskFile,
    fetchTaskMagnet,
    fetchTaskPrefill,
    pauseTasks,
    resumeTasks,
    removeTasks,
    retryTasks,
    retryTasksAsNewGroup,
    redownloadTasks,
    reseedTasks,
    stopSeedingTasks,
    moveTasks,
    deleteTasks,
  };
};
