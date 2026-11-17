// info usagePeriod 日/周/月桶测试：本地时区边界、周一为周起点、跨月不漂移
import {
  bucketKeyOf,
  bucketRangeOf,
  formatLocalDayKey,
  listUsageBucketKeys,
  listLocalDayKeys,
  startOfLocalDay,
  type UsageBucketGranularity,
} from '../usagePeriod';
import { localDateKey } from '../../../main/utils/aiRuntime/ide/chat/usageStatsCore';

/** 本地日期构造（与运行环境时区一致，避免用 UTC 字符串断言） */
const at = (year: number, month: number, day: number, hour = 0, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute, 0, 0).getTime();

describe('usagePeriod 日/周/月桶', () => {
  it('日桶键与既有本地日期键完全一致', () => {
    const samples = [
      at(2026, 1, 5, 0, 0),
      at(2026, 1, 5, 23, 59),
      at(2026, 3, 1, 0, 0),
      at(2026, 12, 31, 12, 0),
    ];
    for (const sample of samples) {
      expect(bucketKeyOf(sample, 'day')).toBe(formatLocalDayKey(new Date(sample)));
      expect(bucketKeyOf(sample, 'day')).toBe(localDateKey(sample));
    }
  });

  it('周桶以本地周一为起点，周日仍归入同一周', () => {
    // info 2026-01-05 是周一；1 月 11 日周日仍属同一周
    expect(bucketKeyOf(at(2026, 1, 5, 0, 0), 'week')).toBe('2026-01-05');
    expect(bucketKeyOf(at(2026, 1, 11, 23, 59), 'week')).toBe('2026-01-05');
    expect(bucketKeyOf(at(2026, 1, 12, 0, 0), 'week')).toBe('2026-01-12');
  });

  it('周桶跨月不漂移', () => {
    // info 2026-02-01 是周日，归属 2026-01-26 周
    expect(bucketKeyOf(at(2026, 2, 1, 12, 0), 'week')).toBe('2026-01-26');
    expect(bucketKeyOf(at(2026, 3, 1, 0, 0), 'week')).toBe('2026-02-23');
  });

  it('月桶键为本地年月', () => {
    expect(bucketKeyOf(at(2026, 1, 31, 23, 59), 'month')).toBe('2026-01');
    expect(bucketKeyOf(at(2026, 2, 1, 0, 0), 'month')).toBe('2026-02');
  });

  it('日桶范围覆盖本地全天，结束为次日零点（不含）', () => {
    const range = bucketRangeOf(at(2026, 1, 5, 15, 0), 'day');
    expect(range.startMs).toBe(at(2026, 1, 5, 0, 0));
    expect(range.endMs).toBe(at(2026, 1, 6, 0, 0));
  });

  it('周桶范围为本地周一零点到下一周一零点（不含）', () => {
    const range = bucketRangeOf(at(2026, 1, 7, 15, 0), 'week');
    expect(range.startMs).toBe(at(2026, 1, 5, 0, 0));
    expect(range.endMs).toBe(at(2026, 1, 12, 0, 0));
    expect(range.key).toBe('2026-01-05');
  });

  it('月桶范围为本地月初到次月初（不含）', () => {
    const range = bucketRangeOf(at(2026, 2, 18, 9, 0), 'month');
    expect(range.startMs).toBe(at(2026, 2, 1, 0, 0));
    expect(range.endMs).toBe(at(2026, 3, 1, 0, 0));
    expect(range.key).toBe('2026-02');
  });

  it('月桶跨年递增正确', () => {
    const keys = listUsageBucketKeys(
      at(2026, 11, 15, 0, 0),
      at(2027, 1, 10, 0, 0),
      'month',
    );
    expect(keys).toEqual(['2026-11', '2026-12', '2027-01']);
  });

  it('日/周/月键列表覆盖含头含尾区间', () => {
    const from = at(2026, 1, 5, 8, 0);
    const to = at(2026, 1, 20, 20, 0);
    expect(listUsageBucketKeys(from, to, 'day')).toHaveLength(
      listLocalDayKeys(from, to).length,
    );
    expect(listUsageBucketKeys(from, to, 'week')).toEqual([
      '2026-01-05',
      '2026-01-12',
      '2026-01-19',
    ]);
    expect(listUsageBucketKeys(from, to, 'month')).toEqual(['2026-01']);
  });

  it('区间端点落在桶边界时不丢桶', () => {
    const from = at(2026, 1, 5, 0, 0);
    const to = at(2026, 1, 12, 0, 0);
    expect(listUsageBucketKeys(from, to, 'week')).toEqual(['2026-01-05', '2026-01-12']);
  });

  it('非法区间返回空列表', () => {
    const from = at(2026, 1, 10, 0, 0);
    const to = at(2026, 1, 1, 0, 0);
    const granularities: UsageBucketGranularity[] = ['day', 'week', 'month'];
    for (const granularity of granularities) {
      expect(listUsageBucketKeys(from, to, granularity)).toEqual([]);
    }
  });

  it('本地零点构造不受跨时区 UTC 字符串影响', () => {
    const start = startOfLocalDay(new Date(at(2026, 6, 15, 23, 30)));
    expect(start.getHours()).toBe(0);
    expect(start.getMinutes()).toBe(0);
    expect(bucketKeyOf(start.getTime(), 'day')).toBe('2026-06-15');
  });
});
