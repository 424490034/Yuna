import type { DownloadTaskView } from '../../Downloads/types';

/** 仪表盘任务操作 */
export type DashboardTaskAction = 'pause' | 'resume' | 'retry';

/** 仪表盘任务状态排序权重 */
const STATUS_WEIGHT: Record<string, number> = {
  active: 0,
  waiting: 1,
  paused: 2,
  error: 3,
};

/** 参与实时活动展示的任务状态 */
const LIVE_STATUSES = new Set(['active', 'waiting', 'paused']);

/** 参与任务磁贴展示的任务状态 */
const RECENT_STATUSES = new Set(['active', 'waiting', 'paused', 'error']);

/**
 * 筛选实时活动任务
 * @param tasks 任务列表
 * @returns 实时活动任务
 */
export const selectLiveTasks = (
  tasks: DownloadTaskView[],
): DownloadTaskView[] => tasks.filter((task) => LIVE_STATUSES.has(task.status));

/**
 * 筛选近期任务并按状态与创建时间排序
 * @param tasks 任务列表
 * @returns 近期任务
 */
export const selectRecentTasks = (
  tasks: DownloadTaskView[],
): DownloadTaskView[] =>
  tasks
    .filter((task) => RECENT_STATUSES.has(task.status))
    .slice()
    .sort((left, right) => {
      const weight =
        (STATUS_WEIGHT[left.status] ?? 99) -
        (STATUS_WEIGHT[right.status] ?? 99);
      if (weight !== 0) {
        return weight;
      }
      return right.createdAt - left.createdAt;
    });
