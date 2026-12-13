// info 日程文案与时间输入辅助：运行时间由后台闹钟按本地日历计算，这里只做展示与校验
import type { Schedule } from './types';

/** 星期简称，周日在前（与 Date#getDay 一致） */
export const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

/** 月份简称，一月在前 */
export const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'] as const;

/** 一天中每个刻钟（96 项），用于时间下拉列表 */
export const QUARTER_HOURS: readonly string[] = Array.from({ length: 96 }, (_, index) => {
  const hour = String(Math.floor(index / 4)).padStart(2, '0');
  const minute = String((index % 4) * 15).padStart(2, '0');
  return `${hour}:${minute}`;
});

/** 本地墙钟时间转时间戳 */
function wallTime(year: number, month: number, day: number, hour: number, minute: number): number {
  if (year < 0 || year >= 100) {
    return +new Date(year, month, day, hour, minute);
  }
  const date = new Date(year + 400, month, day, hour, minute);
  date.setFullYear(date.getFullYear() - 400);
  return +date;
}

/** 计算某月天数 */
function monthLength(year: number, month: number): number {
  const end = new Date(0);
  end.setUTCFullYear(year, month + 1, 0);
  return end.getUTCDate();
}

/**
 * 计算严格晚于 after 的下一次运行时间
 * @param schedule 计划
 * @param after 起始时间
 * @returns 下次时间戳；无法计算返回 undefined
 */
export function nextRunAt(schedule: Schedule, after: number): number | undefined {
  if (!schedule || typeof schedule.time !== 'string' || !Number.isFinite(after)) {
    return undefined;
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) {
    return undefined;
  }
  const hour = Number(schedule.time.slice(0, 2));
  const minute = Number(schedule.time.slice(3));
  const now = new Date(after);
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const at = (y: number, m: number, d: number): number => wallTime(y, m, d, hour, minute);
  const clamped = (y: number, m: number, d: number): number => at(y, m, Math.min(d, monthLength(y, m)));
  switch (schedule.kind) {
    case 'once': {
      if (!/^\d{4,}-\d{2}-\d{2}$/.test(schedule.date)) {
        return undefined;
      }
      const onceYear = Number(schedule.date.slice(0, -6));
      const onceMonth = Number(schedule.date.slice(-5, -3)) - 1;
      const onceDay = Number(schedule.date.slice(-2));
      if (onceYear < 1 || onceMonth < 0 || onceMonth > 11 || onceDay < 1 || onceDay > monthLength(onceYear, onceMonth)) {
        return undefined;
      }
      const onceAt = at(onceYear, onceMonth, onceDay);
      return onceAt > after ? onceAt : undefined;
    }
    case 'daily': {
      const today = at(year, month, day);
      return today > after ? today : at(year, month, day + 1);
    }
    case 'weekly': {
      const daysAhead = (schedule.weekday - now.getDay() + 7) % 7;
      const weeklyAt = at(year, month, day + daysAhead);
      return weeklyAt > after ? weeklyAt : at(year, month, day + daysAhead + 7);
    }
    case 'monthly': {
      const monthlyAt = clamped(year, month, schedule.day);
      return monthlyAt > after ? monthlyAt : clamped(year, month + 1, schedule.day);
    }
    case 'yearly': {
      const targetMonth = schedule.month - 1;
      const yearlyAt = clamped(year, targetMonth, schedule.day);
      return yearlyAt > after ? yearlyAt : clamped(year + 1, targetMonth, schedule.day);
    }
    default:
      return undefined;
  }
}

/** `HH:MM` 规范化：接受 `9`、`9am`、`9:30 pm`、`0930`、`21:15`，非法返回 null */
export function parseTime(raw: string): string | null {
  const match = /^\s*(\d{1,2})(?::?(\d{2}))?\s*(a|am|p|pm)?\s*$/i.exec(raw);
  if (match === null) {
    return null;
  }
  let hour = Number(match[1]);
  const minute = match[2] === undefined ? 0 : Number(match[2]);
  const meridiem = match[3]?.toLowerCase()[0];
  if (minute > 59) {
    return null;
  }
  if (meridiem !== undefined) {
    if (hour < 1 || hour > 12) {
      return null;
    }
    hour = (hour % 12) + (meridiem === 'p' ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** 本地日期 `YYYY-MM-DD` */
export function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 计划的一句话文案 */
export function scheduleCaption(schedule: Schedule): string {
  switch (schedule.kind) {
    case 'once':
      return `一次 ${schedule.date} ${schedule.time}`;
    case 'daily':
      return `每天 ${schedule.time}`;
    case 'weekly':
      return `${WEEKDAYS[schedule.weekday]} ${schedule.time}`;
    case 'monthly':
      return `每月 ${schedule.day} 日 ${schedule.time}`;
    case 'yearly':
      return `${MONTHS[schedule.month - 1] ?? '?'}${schedule.day} 日 ${schedule.time}`;
  }
}

/** “下次：周一 09:00”，超过六天显示日期；永不再运行返回 null */
export function nextRunLabel(schedule: Schedule, now: number): string | null {
  const at = nextRunAt(schedule, now);
  if (at === undefined) {
    return null;
  }
  const date = new Date(at);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const days = Math.floor((at - now) / 86_400_000);
  if (days < 6) {
    return `下次：${WEEKDAYS[date.getDay()]} ${time}`;
  }
  const year = date.getFullYear() === new Date(now).getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `下次：${WEEKDAYS[date.getDay()]} ${MONTHS[date.getMonth()]}${date.getDate()}${year} ${time}`;
}
