// info usagePeriod 单测：本地时区区间边界与日期键
import {
  formatLocalDayKey,
  listLocalDayKeys,
  resolveUsagePeriodRange,
} from '../usagePeriod';

describe('usagePeriod', () => {
  it('本月区间从当月 1 日 00:00 开始', () => {
    const now = new Date(2026, 10, 10, 15, 30, 0);
    const range = resolveUsagePeriodRange('month', now);
    expect(range.fromMs).toBe(new Date(2026, 10, 1, 0, 0, 0, 0).getTime());
    expect(range.toMs).toBe(now.getTime());
  });

  it('7 天区间含今天往前 6 天', () => {
    const now = new Date(2026, 10, 10, 15, 30, 0);
    const range = resolveUsagePeriodRange('7d', now);
    expect(range.fromMs).toBe(new Date(2026, 10, 4, 0, 0, 0, 0).getTime());
  });

  it('14 天与 30 天区间起始日正确', () => {
    const now = new Date(2026, 10, 10, 9, 0, 0);
    expect(resolveUsagePeriodRange('14d', now).fromMs).toBe(
      new Date(2026, 9, 28, 0, 0, 0, 0).getTime()
    );
    expect(resolveUsagePeriodRange('30d', now).fromMs).toBe(
      new Date(2026, 9, 12, 0, 0, 0, 0).getTime()
    );
  });

  it('日期键使用本地时区', () => {
    expect(formatLocalDayKey(new Date(2026, 0, 5, 23, 59, 59))).toBe('2026-01-05');
  });

  it('列出区间内全部日期键', () => {
    const keys = listLocalDayKeys(
      new Date(2026, 0, 5, 0, 0, 0, 0).getTime(),
      new Date(2026, 0, 7, 12, 0, 0, 0).getTime()
    );
    expect(keys).toEqual(['2026-01-05', '2026-01-06', '2026-01-07']);
  });
});
