// info 用量/费用统计区间口径（渲染层与测试共用；本地时区）

/** 统计区间类型：本月至今 / 近 7 天 / 近 14 天 / 近 30 天 */
export type UsagePeriod = 'month' | '7d' | '14d' | '30d';

/** 区间选项（顺序即界面展示顺序） */
export const USAGE_PERIODS: readonly UsagePeriod[] = ['month', '7d', '14d', '30d'];

/** 本地日期键（YYYY-MM-DD） */
export function formatLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 本地当天 00:00 */
export function startOfLocalDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

/**
 * 解析统计区间边界（本地时区；结束时间为当前时刻）
 * @param period 区间类型
 * @param now 当前时刻（测试注入）
 * @returns fromMs 含头 / toMs 含尾
 */
export function resolveUsagePeriodRange(
  period: UsagePeriod,
  now: Date
): { fromMs: number; toMs: number } {
  const toMs = now.getTime();
  if (period === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    return { fromMs: start.getTime(), toMs };
  }
  const days = period === '7d' ? 7 : period === '14d' ? 14 : 30;
  const start = startOfLocalDay(now);
  start.setDate(start.getDate() - (days - 1));
  return { fromMs: start.getTime(), toMs };
}

/** 区间内按本地日期列出全部日期键（含首尾） */
export function listLocalDayKeys(fromMs: number, toMs: number): string[] {
  const keys: string[] = [];
  const start = startOfLocalDay(new Date(fromMs));
  const end = startOfLocalDay(new Date(toMs));
  for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    keys.push(formatLocalDayKey(cursor));
  }
  return keys;
}
