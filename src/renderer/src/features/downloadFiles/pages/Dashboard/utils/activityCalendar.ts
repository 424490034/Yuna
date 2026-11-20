import { formatLocalizedDate, t } from '../../../i18n';
import type { QueryActivityResponse } from '../../../../../apis/aria2/downloader';
import type { Aria2ActivityDay } from '../../../../../../../main/utils/aria2/types/monitor';

/** 日历展示天数 */
export const CALENDAR_DAYS = 371;

/** 日历日期单元 */
export interface ActivityCalendarCell {
  /** 日期键 */
  dateKey: string;
  /** 活动强度层级 */
  depth: number;
  /** 是否尚未纳入统计 */
  untracked: boolean;
  /** 悬停说明 */
  title: string;
  /** 提交数量 */
  submitted: number;
  /** 完成数量 */
  downloadCompleted: number;
  /** 补录完成数量 */
  recoveredDownloadCompleted: number;
}

/**
 * 获取本地日期键
 * @param date 日期
 * @returns YYYY-MM-DD
 */
export const toDateKey = (date: Date): string => {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * 获取今日日期键
 * @returns 今日日期键
 */
export const getTodayKey = (): string => toDateKey(new Date());

/**
 * 计算活动强度
 * @param completed 完成数量
 * @returns 强度层级
 */
const activityDepth = (completed: number): number => {
  if (completed <= 0) {
    return 0;
  }
  if (completed === 1) {
    return 1;
  }
  if (completed <= 3) {
    return 2;
  }
  if (completed <= 7) {
    return 3;
  }
  return 4;
};

/**
 * 格式化覆盖率日期
 * @param time 时间戳
 * @returns 可读日期
 */
export const formatCoverageDate = (time: number): string => {
  if (!Number.isFinite(time) || time <= 0) {
    return t('Unknown');
  }
  return formatLocalizedDate(time);
};

/**
 * 构建最近活动日历
 * @param snapshot 活动快照
 * @returns 日历日期单元
 */
export const buildActivityCalendar = (
  snapshot: QueryActivityResponse | null,
): ActivityCalendarCell[] => {
  const dayMap = new Map(
    (snapshot?.days ?? []).map((day: Aria2ActivityDay) => [day.dateKey, day]),
  );
  const trackingStartedAt = snapshot?.coverage.trackingStartedAt ?? 0;
  const today = new Date();
  const result: ActivityCalendarCell[] = [];

  for (let offset = CALENDAR_DAYS - 1; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const dateKey = toDateKey(date);
    const dayEnd = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() + 1,
    ).getTime();
    const entry = dayMap.get(dateKey);
    const submitted = entry?.submitted ?? 0;
    const downloadCompleted = entry?.downloadCompleted ?? 0;
    const recoveredDownloadCompleted =
      entry?.recoveredDownloadCompleted ?? 0;

    result.push({
      dateKey,
      depth: activityDepth(downloadCompleted),
      untracked: trackingStartedAt >= dayEnd,
      title: t('{0}: submitted {1}, completed {2}, recovered {3}', {
        '0': dateKey,
        '1': submitted,
        '2': downloadCompleted,
        '3': recoveredDownloadCompleted,
      }),
      submitted,
      downloadCompleted,
      recoveredDownloadCompleted,
    });
  }

  return result;
};

/**
 * 构建月份标签
 * @param calendar 日历日期单元
 * @returns 周索引到月份标签的映射
 */
export const buildMonthLabels = (
  calendar: ActivityCalendarCell[],
): Map<number, string> => {
  const labels = new Map<number, string>();
  let lastMonth = '';

  calendar.forEach((day, index) => {
    const month = day.dateKey.slice(5, 7);
    if (month !== lastMonth) {
      labels.set(
        Math.floor(index / 7),
        t('Month {0}', { '0': Number(month) }),
      );
      lastMonth = month;
    }
  });

  return labels;
};
