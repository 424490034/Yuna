import { useCallback, useState } from 'react';
import {
  useBatchPauseTask,
  useBatchRemoveTask,
  useBatchResumeTask,
  useForcePauseTask,
  usePauseTask,
  useReAddTask,
  useRemoveTask,
  useRestartTask,
  useResumeTask,
  useStopSeeding,
} from '../../../../../apis/aria2/task';
import { useRemoveTaskResult } from '../../../../../apis/aria2/query';
import { useBatchDeleteFiles } from '../../../../../apis/aria2/downloader';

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
    async (gid: string, action: () => Promise<unknown>) => {
      markPending([gid], true);
      try {
        await action();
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

  // 重新下载完成任务
  const redownloadTask = useCallback(
    (gid: string) =>
      runSingleAction(gid, () =>
        reAddTask({ data: { gid, mode: 'redownload' } }),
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
            '部分任务操作失败';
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
    removeTask,
    forcePauseTask,
    redownloadTask,
    reseedTask,
    stopSeedingTask,
    pauseTasks,
    resumeTasks,
    removeTasks,
    deleteTasks,
  };
};
