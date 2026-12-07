import { useCallback } from 'react';
import { useOpenTaskFolder } from '../../../../../apis/aria2/app';
import type { DownloadTaskView } from '../types';
import type { useTaskActions } from './useTaskActions';

/** 批次操作 */
export const useDownloadGroupActions = (
  taskActions: ReturnType<typeof useTaskActions>,
) => {
  const [, openTaskFolder] = useOpenTaskFolder();

  // 暂停批次内活动与等待任务
  const pauseGroup = useCallback(
    async (group: DownloadTaskView) => {
      const gids = (group.children ?? [])
        .filter(
          (task) => task.status === 'active' || task.status === 'waiting',
        )
        .map((task) => task.id);
      if (gids.length > 0) {
        await taskActions.pauseTasks(gids);
      }
    },
    [taskActions],
  );

  // 恢复批次内暂停任务
  const resumeGroup = useCallback(
    async (group: DownloadTaskView) => {
      const gids = (group.children ?? [])
        .filter((task) => task.status === 'paused')
        .map((task) => task.id);
      if (gids.length > 0) {
        await taskActions.resumeTasks(gids);
      }
    },
    [taskActions],
  );

  // 整批重试并生成新批次
  const retryGroup = useCallback(
    async (group: DownloadTaskView) => {
      const gids = (group.children ?? [])
        .filter((task) => task.status === 'error')
        .map((task) => task.id);
      if (gids.length > 0) {
        await taskActions.retryTasksAsNewGroup(gids);
      }
    },
    [taskActions],
  );

  // 打开批次首个可用位置
  const openGroupFolder = useCallback(
    async (group: DownloadTaskView) => {
      const first = group.children?.find(
        (task) => task.filePath || task.dir,
      );
      const target = first?.filePath || first?.dir;
      if (!target) {
        return;
      }
      await openTaskFolder({
        data: { path: target, select: Boolean(first?.filePath) },
      });
    },
    [openTaskFolder],
  );

  return { pauseGroup, resumeGroup, retryGroup, openGroupFolder };
};
