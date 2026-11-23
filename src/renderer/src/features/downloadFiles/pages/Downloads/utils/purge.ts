import type { DownloadTaskView } from '../types';

/** 可清理的终态 */
const PURGEABLE_STATUSES = new Set(['complete', 'error', 'removed']);

/**
 * 统计可清理的终态任务数量
 * @param tasks 任务列表
 * @returns 可清理数量
 */
export const countPurgeableTasks = (
  tasks: readonly DownloadTaskView[],
): number =>
  tasks.filter((task) => PURGEABLE_STATUSES.has(task.status)).length;
