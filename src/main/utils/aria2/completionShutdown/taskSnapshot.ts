import type { Aria2MonitorTask } from '../types/monitor';

/** 任务快照监听器 */
type TaskSnapshotListener = (
  tasks: Aria2MonitorTask[],
  ready: boolean,
) => void;

/** 当前监听器 */
let listener: TaskSnapshotListener | null = null;

/**
 * 注册任务快照监听器
 * @param next 监听器，null 表示移除
 */
export const setCompletionShutdownTaskListener = (
  next: TaskSnapshotListener | null,
): void => {
  listener = next;
};

/**
 * 发布任务快照供完成后关机状态机评估
 * @param tasks 任务快照
 * @param ready 监控基线是否就绪
 */
export const publishCompletionShutdownTasks = (
  tasks: Aria2MonitorTask[],
  ready: boolean,
): void => {
  listener?.(tasks, ready);
};
