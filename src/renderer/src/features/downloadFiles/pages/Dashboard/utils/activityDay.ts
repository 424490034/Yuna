import type { Aria2ActivityEvent } from '../../../../../../../main/utils/aria2/types/monitor';
import type { DownloadTaskView } from '../../Downloads/types';
import type { ActivityCalendarCell } from './activityCalendar';
import { toDateKey } from './activityCalendar';

/** 当天任务统计 */
export interface DayTaskStats {
  /** 提交数量 */
  submitted: number;
  /** 完成数量 */
  completed: number;
  /** 补录完成数量 */
  recovered: number;
  /** 失败数量 */
  failed: number;
  /** 传输字节数 */
  transferredBytes: number;
}

/** 当天统计入参 */
export interface BuildDayStatsInput {
  /** 日期键 */
  dateKey: string;
  /** 日期单元 */
  cell?: ActivityCalendarCell;
  /** 活动事件 */
  events: Aria2ActivityEvent[];
  /** 当天任务 */
  tasks: DownloadTaskView[];
}

/**
 * 获取任务时间对应日期键
 * @param time 时间戳
 * @returns 日期键
 */
const getTimeKey = (time: number): string =>
  time > 0 ? toDateKey(new Date(time)) : '';

/**
 * 判断任务是否属于指定日期
 * @param task 任务视图
 * @param dateKey 日期键
 * @returns 是否属于该日期
 */
export const isTaskOnDate = (
  task: DownloadTaskView,
  dateKey: string,
): boolean =>
  getTimeKey(task.createdAt) === dateKey ||
  getTimeKey(task.finishedAt) === dateKey;

/**
 * 筛选指定日期任务并按最近时间排序
 * @param tasks 任务列表
 * @param dateKey 日期键
 * @returns 当天任务
 */
export const selectDayTasks = (
  tasks: DownloadTaskView[],
  dateKey: string,
): DownloadTaskView[] =>
  tasks
    .filter((task) => isTaskOnDate(task, dateKey))
    .slice()
    .sort(
      (left, right) =>
        Math.max(right.finishedAt, right.createdAt) -
        Math.max(left.finishedAt, left.createdAt),
    );

/**
 * 构建当天任务统计
 * @param input 统计入参
 * @returns 当天统计
 */
export const buildDayStats = ({
  dateKey,
  cell,
  events,
  tasks,
}: BuildDayStatsInput): DayTaskStats => {
  // 失败任务标识集合，合并事件与任务状态避免重复计数
  const failedIds = new Set<string>();
  events.forEach((event) => {
    if (event.action !== 'error') {
      return;
    }
    if (getTimeKey(event.createTime) === dateKey) {
      failedIds.add(event.gid);
    }
  });
  tasks.forEach((task) => {
    if (
      task.status === 'error' &&
      getTimeKey(task.finishedAt) === dateKey
    ) {
      failedIds.add(task.id);
    }
  });
  // 仅统计当天完成任务的累计字节，避免跨天重复
  const transferredBytes = tasks.reduce(
    (total, task) =>
      getTimeKey(task.finishedAt) === dateKey
        ? total + Math.max(0, task.completedBytes)
        : total,
    0,
  );

  return {
    submitted: cell?.submitted ?? 0,
    completed: cell?.downloadCompleted ?? 0,
    recovered: cell?.recoveredDownloadCompleted ?? 0,
    failed: failedIds.size,
    transferredBytes,
  };
};
