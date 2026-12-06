import { t } from '../../../i18n';
import { useCallback, useRef, useState } from 'react';
import { useTaskActions } from '../../Downloads/hooks/useTaskActions';
import { useDownloadCenterNav } from '../../../providers/useDownloadCenterNav';
import { useMessage } from '../../../../../hooks/useMessage';
import type { DashboardTaskAction } from '../utils/taskOrder';
import type { DownloadTaskView } from '../../Downloads/types';

/**
 * 解析操作失败文案
 * @param action 任务操作
 * @returns 失败文案
 */
const resolveFailureText = (action: DashboardTaskAction): string => {
  if (action === 'pause') {
    return t('Pause failed');
  }
  if (action === 'resume') {
    return t('Resume failed');
  }
  return t('Retry failed');
};

/**
 * 仪表盘任务操作
 * 统一处理暂停、恢复、重试、打开详情与下载中心跳转
 * @returns 任务操作与处理中状态
 */
export const useDashboardTaskActions = () => {
  const {
    pauseTask,
    resumeTask,
    retryTask,
    pauseTasks,
    resumeTasks,
    retryTasksAsNewGroup,
  } = useTaskActions();
  const { navigate, setFilter, setFocusTaskId, setFocusGroupId } =
    useDownloadCenterNav();
  const message = useMessage();
  // 处理中的任务
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  // 防止重复提交
  const inFlightRef = useRef(new Set<string>());

  /**
   * 标记任务为处理中
   * @param taskId 任务标识
   * @param active 是否处理中
   */
  const markPending = useCallback((taskId: string, active: boolean) => {
    setPendingIds((previous) => {
      if (active) {
        return previous.includes(taskId) ? previous : [...previous, taskId];
      }
      return previous.filter((id) => id !== taskId);
    });
  }, []);

  /**
   * 执行任务操作
   * @param action 操作
   * @param taskId 任务标识
   * @returns 是否成功
   */
  const runAction = useCallback(
    async (
      action: DashboardTaskAction,
      taskId: string,
    ): Promise<boolean> => {
      if (inFlightRef.current.has(taskId)) {
        return false;
      }
      inFlightRef.current.add(taskId);
      markPending(taskId, true);
      try {
        if (action === 'pause') {
          await pauseTask(taskId);
        } else if (action === 'resume') {
          await resumeTask(taskId);
        } else {
          await retryTask(taskId);
        }
        return true;
      } catch (error) {
        message.error(
          (error as Error).message || resolveFailureText(action),
        );
        return false;
      } finally {
        inFlightRef.current.delete(taskId);
        markPending(taskId, false);
      }
    },
    [markPending, message, pauseTask, resumeTask, retryTask],
  );

  /**
   * 打开任务详情
   * @param taskId 任务标识
   */
  const openTask = useCallback(
    (taskId: string) => {
      setFilter('all');
      setFocusGroupId(null);
      setFocusTaskId(taskId);
      navigate('downloads');
    },
    [navigate, setFilter, setFocusGroupId, setFocusTaskId],
  );

  /**
   * 打开批次详情
   * @param groupId 批次标识
   */
  const openGroup = useCallback(
    (groupId: string) => {
      setFilter('all');
      setFocusTaskId(null);
      setFocusGroupId(groupId);
      navigate('downloads');
    },
    [navigate, setFilter, setFocusGroupId, setFocusTaskId],
  );

  /**
   * 执行批次操作
   * @param action 操作
   * @param group 批次父行
   */
  const runGroupAction = useCallback(
    async (
      action: DashboardTaskAction,
      group: DownloadTaskView,
    ): Promise<boolean> => {
      const children = group.children ?? [];
      if (action === 'pause') {
        await pauseTasks(
          children
            .filter(
              (task) =>
                task.status === 'active' || task.status === 'waiting',
            )
            .map((task) => task.id),
        );
        return true;
      }
      if (action === 'resume') {
        await resumeTasks(
          children
            .filter((task) => task.status === 'paused')
            .map((task) => task.id),
        );
        return true;
      }
      if (action === 'retry') {
        await retryTasksAsNewGroup(
          children
            .filter((task) => task.status === 'error')
            .map((task) => task.id),
        );
        return true;
      }
      return false;
    },
    [pauseTasks, resumeTasks, retryTasksAsNewGroup],
  );

  /**
   * 打开下载中心活动任务
   */
  const openDownloads = useCallback(() => {
    setFilter('active');
    navigate('downloads');
  }, [navigate, setFilter]);

  return {
    pendingIds,
    runAction,
    runGroupAction,
    openTask,
    openGroup,
    openDownloads,
  };
};
