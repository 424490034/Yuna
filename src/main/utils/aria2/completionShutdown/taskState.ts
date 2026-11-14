import type { Aria2MonitorTask } from '../types/monitor';

/**
 * 判断任务是否已结束且不再产生传输
 * BT 做种属于完成后的稳定状态，不阻塞关机
 * @param task 监控任务
 * @returns 是否已结束
 */
export const isTaskFinished = (task: Aria2MonitorTask): boolean => {
  if (task.status === 'complete') {
    return true;
  }
  return (
    task.status === 'active' &&
    task.isBitTorrent &&
    task.seeder === true &&
    task.totalLength > 0 &&
    task.completedLength >= task.totalLength
  );
};

/**
 * 判断任务快照是否存在未完成或失败任务
 * @param tasks 任务快照
 * @returns 是否存在活动或错误任务
 */
export const hasActiveOrFailedTask = (tasks: Aria2MonitorTask[]): boolean =>
  tasks.some((task) => !isTaskFinished(task));
