/**
 * stamp — 对话消息时间戳展示格式（今天只给时间，跨天补日期）。
 */

/** 一天的毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 两位补零 */
const pad = (value: number): string => String(value).padStart(2, '0');

/** 时:分:秒 */
const clockOf = (date: Date): string =>
  `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;

/** 本地日界（当天 00:00）时间戳 */
const startOfDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** 时间戳 → 展示文本：今天 HH:mm:ss；昨天带「昨天」；同年补月日；跨年补年份 */
export const formatStamp = (ts: number, now: number = Date.now()): string => {
  if (!Number.isFinite(ts) || ts <= 0) {
    return '';
  }
  /** 消息时间 */
  const date = new Date(ts);
  /** 当前时间 */
  const today = new Date(now);
  /** 相差天数（本地日界） */
  const days = Math.round((startOfDay(today) - startOfDay(date)) / DAY_MS);
  /** 时钟部分 */
  const clock = clockOf(date);
  if (days <= 0) {
    return clock;
  }
  if (days === 1) {
    return `昨天 ${clock}`;
  }
  const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`;
  if (date.getFullYear() === today.getFullYear()) {
    return `${monthDay} ${clock}`;
  }
  return `${date.getFullYear()}年${monthDay} ${clock}`;
};
