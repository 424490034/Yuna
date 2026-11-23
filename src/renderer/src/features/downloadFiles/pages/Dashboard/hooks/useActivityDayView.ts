import { useCallback, useMemo, useState } from 'react';
import type { Aria2ActivityEvent } from '../../../../../../../main/utils/aria2/types/monitor';
import type { DownloadTaskView } from '../../Downloads/types';
import type { ActivityCalendarCell } from '../utils/activityCalendar';
import { getTodayKey } from '../utils/activityCalendar';
import {
  buildDayStats,
  selectDayTasks,
  type DayTaskStats,
} from '../utils/activityDay';

/** 当天视图入参 */
export interface ActivityDayViewInput {
  /** 活动日历 */
  calendar: ActivityCalendarCell[];
  /** 全部任务 */
  tasks: DownloadTaskView[];
  /** 活动事件 */
  events: Aria2ActivityEvent[];
  /** 受控选中日期 */
  selectedDateKey?: string;
  /** 选中日期回调 */
  onSelectDate?: (dateKey: string) => void;
}

/** 当天视图结果 */
export interface ActivityDayView {
  /** 选中日期键 */
  selectedDateKey: string;
  /** 选中日期单元 */
  selectedCell: ActivityCalendarCell | undefined;
  /** 当天任务 */
  dayTasks: DownloadTaskView[];
  /** 当天统计 */
  dayStats: DayTaskStats;
  /** 选中任务标识 */
  selectedTaskId: string | null;
  /** 是否展开当天任务 */
  daySectionOpen: boolean;
  /** 选择日期 */
  selectDate: (dateKey: string) => void;
  /** 选择任务 */
  selectTask: (taskId: string) => void;
  /** 收起当天任务 */
  closeDaySection: () => void;
}

/**
 * 活动当天视图
 * 统一维护日期选择、当天任务与统计
 * @param input 视图入参
 * @returns 当天视图
 */
export const useActivityDayView = ({
  calendar,
  tasks,
  events,
  selectedDateKey,
  onSelectDate,
}: ActivityDayViewInput): ActivityDayView => {
  // 内部日期选择
  const [internalDateKey, setInternalDateKey] = useState<string>(() =>
    getTodayKey(),
  );
  // 手动选中任务
  const [manualTaskId, setManualTaskId] = useState<string | null>(null);
  // 是否展开当天任务
  const [daySectionOpen, setDaySectionOpen] = useState(false);
  // 当前日期键
  const activeDateKey = selectedDateKey ?? internalDateKey;
  // 当前日期单元
  const selectedCell =
    calendar.find((day) => day.dateKey === activeDateKey) ??
    calendar[calendar.length - 1];
  // 实际日期键
  const resolvedDateKey = selectedCell?.dateKey ?? activeDateKey;
  // 当天任务
  const dayTasks = useMemo(
    () => selectDayTasks(tasks, resolvedDateKey),
    [resolvedDateKey, tasks],
  );
  // 当天统计
  const dayStats = useMemo(
    () =>
      buildDayStats({
        dateKey: resolvedDateKey,
        cell: selectedCell,
        events,
        tasks: dayTasks,
      }),
    [dayTasks, events, resolvedDateKey, selectedCell],
  );
  // 实际选中任务
  const selectedTaskId = useMemo(
    () =>
      dayTasks.find((task) => task.id === manualTaskId)?.id ??
      dayTasks[0]?.id ??
      null,
    [dayTasks, manualTaskId],
  );

  /**
   * 选择日期
   * @param dateKey 日期键
   */
  const selectDate = useCallback(
    (dateKey: string) => {
      if (selectedDateKey === undefined) {
        setInternalDateKey(dateKey);
      }
      setManualTaskId(null);
      setDaySectionOpen(true);
      onSelectDate?.(dateKey);
    },
    [onSelectDate, selectedDateKey],
  );

  /** 收起当天任务并回到实时活动 */
  const closeDaySection = useCallback(() => {
    setDaySectionOpen(false);
  }, []);

  return {
    selectedDateKey: resolvedDateKey,
    selectedCell,
    dayTasks,
    dayStats,
    selectedTaskId,
    daySectionOpen,
    selectDate,
    selectTask: setManualTaskId,
    closeDaySection,
  };
};
