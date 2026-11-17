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

/** 统计桶粒度：日 / 周（周一起） / 月 */
export type UsageBucketGranularity = 'day' | 'week' | 'month';

/** 桶范围（本地时区；结束为下一桶起点，不含） */
export interface UsageBucketRange {
  /** 桶键（日/周为 YYYY-MM-DD，月为 YYYY-MM） */
  key: string;
  /** 桶起点（含） */
  startMs: number;
  /** 桶终点（不含） */
  endMs: number;
}

/** 本地周一零点（周桶起点；周日归入上周） */
function startOfLocalWeek(date: Date): Date {
  const start = startOfLocalDay(date);
  // info getDay：0=周日；转换为周一=0 的偏移
  const offset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - offset);
  return start;
}

/** 本地月初零点 */
function startOfLocalMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
}

/** 桶起点（本地时区；周桶以周一为起点） */
function bucketStartOf(atMs: number, granularity: UsageBucketGranularity): Date {
  const date = new Date(atMs);
  if (granularity === 'week') {
    return startOfLocalWeek(date);
  }
  if (granularity === 'month') {
    return startOfLocalMonth(date);
  }
  return startOfLocalDay(date);
}

/** 桶键（日/周为本地 YYYY-MM-DD，月为本地 YYYY-MM） */
export function bucketKeyOf(atMs: number, granularity: UsageBucketGranularity): string {
  const start = bucketStartOf(atMs, granularity);
  if (granularity === 'month') {
    return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
  }
  return formatLocalDayKey(start);
}

/** 桶范围（起点含 / 终点不含；全部使用本地日历推进，跨 DST 不漂移） */
export function bucketRangeOf(atMs: number, granularity: UsageBucketGranularity): UsageBucketRange {
  const start = bucketStartOf(atMs, granularity);
  const end = new Date(start);
  if (granularity === 'month') {
    end.setMonth(end.getMonth() + 1);
  } else if (granularity === 'week') {
    end.setDate(end.getDate() + 7);
  } else {
    end.setDate(end.getDate() + 1);
  }
  return {
    key: bucketKeyOf(start.getTime(), granularity),
    startMs: start.getTime(),
    endMs: end.getTime(),
  };
}

/** 区间内按粒度列出全部桶键（含首尾桶） */
export function listUsageBucketKeys(
  fromMs: number,
  toMs: number,
  granularity: UsageBucketGranularity,
): string[] {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
    return [];
  }
  const keys: string[] = [];
  const start = bucketStartOf(fromMs, granularity);
  const last = bucketStartOf(toMs, granularity);
  for (const cursor = new Date(start); cursor <= last; ) {
    keys.push(bucketKeyOf(cursor.getTime(), granularity));
    if (granularity === 'month') {
      cursor.setDate(1);
      cursor.setMonth(cursor.getMonth() + 1);
    } else if (granularity === 'week') {
      cursor.setDate(cursor.getDate() + 7);
    } else {
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  return keys;
}
