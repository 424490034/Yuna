// info 消耗看板日/周/月桶与时区边界测试
import { buildCostDashboard } from '../costDashboardCore';
import type { IdeUsageEvent } from '../../chat/usageStatsService';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../../petDesktop/petSettings';

/** 全局 USD 计费上下文 */
const ctxUsd: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 7,
};

/** 设置价目（每百万 token） */
const price = (overrides: Partial<PetModelPrice> = {}): PetModelPrice => ({
  currency: 'USD',
  providerId: 'prov-a',
  modelId: 'gpt-x',
  crossProvider: true,
  markupMode: 'none',
  markupValue: 0,
  input: 1,
  output: 2,
  cacheRead: 0.1,
  cacheWrite: 0.5,
  ...overrides,
});

/** 本地时间构造 */
const at = (day: number, hour = 10): number => new Date(2026, 0, day, hour, 0, 0, 0).getTime();

/** 事件构造 */
const event = (overrides: Partial<IdeUsageEvent> = {}): IdeUsageEvent => ({
  at: at(5),
  modelId: 'gpt-x',
  providerId: 'prov-a',
  threadId: 't1',
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  purpose: 'turn',
  ...overrides,
});

/** 区间 2026-01-01 ~ 2026-01-31 */
const fromMs = new Date(2026, 0, 1, 0, 0, 0, 0).getTime();
const toMs = new Date(2026, 0, 31, 23, 59, 59, 999).getTime();

describe('costDashboardCore 日/周/月桶', () => {
  it('周桶以周一为界聚合，跨周拆分', () => {
    const result = buildCostDashboard({
      events: [
        event({ at: at(5), input: 1_000_000 }),
        event({ at: at(11, 23), input: 2_000_000 }),
        event({ at: at(12), input: 3_000_000 }),
      ],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.weekly.map((row) => row.bucketKey)).toEqual(['2026-01-05', '2026-01-12']);
    expect(result.weekly[0]).toMatchObject({ turnCount: 2, total: 3 });
    expect(result.weekly[1]).toMatchObject({ turnCount: 1, total: 3 });
    expect(result.weekly[0]?.startMs).toBe(new Date(2026, 0, 5, 0, 0, 0, 0).getTime());
    expect(result.weekly[0]?.endMs).toBe(new Date(2026, 0, 12, 0, 0, 0, 0).getTime());
  });

  it('月桶键为本地年月', () => {
    const result = buildCostDashboard({
      events: [event({ at: at(5) }), event({ at: at(28) })],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.monthly).toHaveLength(1);
    expect(result.monthly[0]).toMatchObject({ bucketKey: '2026-01', turnCount: 2 });
  });

  it('本地日界前后分桶与服务端/客户端共享口径一致', () => {
    const result = buildCostDashboard({
      events: [
        event({ at: new Date(2026, 0, 5, 23, 59, 59, 999).getTime(), input: 1_000_000 }),
        event({ at: new Date(2026, 0, 6, 0, 0, 0, 0).getTime(), input: 1_000_000 }),
      ],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.daily.map((row) => row.dayKey)).toEqual(['2026-01-05', '2026-01-06']);
    expect(result.weekly.map((row) => row.bucketKey)).toEqual(['2026-01-05']);
    expect(result.weekly[0]?.turnCount).toBe(2);
    expect(result.monthly.map((row) => row.bucketKey)).toEqual(['2026-01']);
  });

  it('日/周/月桶合计与总量一致', () => {
    const result = buildCostDashboard({
      events: [
        event({ at: at(5), input: 1_000_000 }),
        event({ at: at(12), output: 1_000_000 }),
        event({ at: at(28), cacheRead: 1_000_000 }),
      ],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    /** 求桶合计 */
    const sum = (rows: Array<{ total: number }>): number =>
      rows.reduce((acc, row) => acc + row.total, 0);
    expect(sum(result.daily)).toBeCloseTo(result.totals.total, 9);
    expect(sum(result.weekly)).toBeCloseTo(result.totals.total, 9);
    expect(sum(result.monthly)).toBeCloseTo(result.totals.total, 9);
  });
});
