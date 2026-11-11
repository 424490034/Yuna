// info costDashboardCore 单测：区间聚合、按天/模型/提供商分组、全局币种换算与明细
import { buildCostDashboard } from '../costDashboardCore';
import type { IdeUsageEvent } from '../../chat/usageStatsService';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../../petDesktop/petSettings';

/** 全局美元上下文 */
const ctxUsd: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 2,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 6.6693,
};

/** 全局人民币上下文 */
const ctxCny: PeakPricingContext = { ...ctxUsd, currency: 'CNY' };

/** 价目工厂 */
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

/** 事件工厂 */
const event = (overrides: Partial<IdeUsageEvent> = {}): IdeUsageEvent => ({
  at: new Date(2026, 0, 5, 10, 0, 0).getTime(),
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

/** 区间（覆盖 2026-01-05 ~ 2026-01-06） */
const fromMs = new Date(2026, 0, 5, 0, 0, 0, 0).getTime();
const toMs = new Date(2026, 0, 6, 23, 59, 59, 999).getTime();

describe('costDashboardCore', () => {
  it('聚合总量、token 与事件数', () => {
    const result = buildCostDashboard({
      events: [
        event({ input: 1_000_000 }),
        event({ at: new Date(2026, 0, 6, 9, 0, 0).getTime(), output: 1_000_000 }),
      ],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.currency).toBe('USD');
    expect(result.totals.total).toBeCloseTo(3, 6);
    expect(result.totals.tokens.input).toBe(1_000_000);
    expect(result.totals.tokens.output).toBe(1_000_000);
    expect(result.totals.turnCount).toBe(2);
  });

  it('按本地日期分桶', () => {
    const result = buildCostDashboard({
      events: [
        event({ input: 1_000_000 }),
        event({ at: new Date(2026, 0, 6, 9, 0, 0).getTime(), input: 2_000_000 }),
      ],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.daily.map((row) => row.dayKey)).toEqual(['2026-01-05', '2026-01-06']);
    expect(result.daily[0]?.total).toBeCloseTo(1, 6);
    expect(result.daily[1]?.total).toBeCloseTo(2, 6);
  });

  it('按 provider + 模型聚合，provider 缺失归入 unknown', () => {
    const result = buildCostDashboard({
      events: [
        event({ input: 1_000_000 }),
        event({ modelId: 'gpt-y', providerId: 'prov-b', input: 1_000_000 }),
        event({ modelId: 'gpt-z', providerId: undefined, input: 1_000_000 }),
      ],
      fromMs,
      toMs,
      pricing: [
        price(),
        price({ providerId: 'prov-b', modelId: 'gpt-y', input: 3 }),
        price({ providerId: 'prov-c', crossProvider: true, modelId: 'gpt-z', input: 2 }),
      ],
      ctx: ctxUsd,
    });
    expect(result.byModel).toHaveLength(3);
    expect(result.byModel[0]?.modelId).toBe('gpt-y');
    expect(result.byProvider.map((row) => row.providerId)).toContain('(unknown)');
  });

  it('全局人民币时把美元价目换算为人民币', () => {
    const result = buildCostDashboard({
      events: [event({ input: 1_000_000 })],
      fromMs,
      toMs,
      pricing: [price({ input: 1 })],
      ctx: ctxCny,
    });
    expect(result.currency).toBe('CNY');
    expect(result.totals.total).toBeCloseTo(6.6693, 6);
  });

  it('未配置价目且目录未登记时费用为 0，但 token 仍统计', () => {
    const result = buildCostDashboard({
      events: [event({ modelId: 'not-registered', input: 1_000_000 })],
      fromMs,
      toMs,
      pricing: [],
      ctx: ctxUsd,
    });
    expect(result.totals.total).toBe(0);
    expect(result.totals.tokens.input).toBe(1_000_000);
    expect(result.details).toHaveLength(1);
  });

  it('区间边界含头尾', () => {
    const result = buildCostDashboard({
      events: [event({ at: fromMs }), event({ at: toMs }), event({ at: toMs + 1 })],
      fromMs,
      toMs,
      pricing: [price()],
      ctx: ctxUsd,
    });
    expect(result.totals.turnCount).toBe(2);
  });
});
