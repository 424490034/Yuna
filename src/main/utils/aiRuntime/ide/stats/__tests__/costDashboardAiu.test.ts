/**
 * @jest-environment node
 */
// info AI credits 在看板的三层口径：缺省/畸形为 null（未知），显式 0 为有效 0，不得被 ?? 0 降级

import { buildCostDashboard } from '../costDashboardCore';
import type { CostDashboardEvent } from '../costDashboardTypes';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';

/** 全局币种上下文 */
const ctx: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 7,
};

/** 事件构造 */
function event(overrides: Partial<CostDashboardEvent> = {}): CostDashboardEvent {
  return {
    at: 1000,
    modelId: 'gpt-x',
    providerId: 'prov-a',
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    purpose: 'turn',
    ...overrides,
  };
}

/** 构建看板 */
function build(events: CostDashboardEvent[]): ReturnType<typeof buildCostDashboard> {
  return buildCostDashboard({
    events,
    fromMs: 0,
    toMs: Number.MAX_SAFE_INTEGER,
    pricing: [],
    ctx,
  });
}

describe('costDashboard AI credits', () => {
  it('无上报区间为 null，不得降级为 0', () => {
    const result = build([event({ input: 10 })]);
    expect(result.totals.aiuNano).toBeNull();
    expect(result.details[0]?.aiuNano).toBeNull();
  });

  it('显式 0 为有效值', () => {
    const result = build([event({ aiuNano: 0 })]);
    expect(result.totals.aiuNano).toBe(0);
    expect(result.byModel[0]?.aiuNano).toBe(0);
    expect(result.details[0]?.aiuNano).toBe(0);
  });

  it('多事件求和，缺失不覆盖已知值', () => {
    const result = build([event({ aiuNano: 5 }), event({ at: 2000 }), event({ at: 3000, aiuNano: 0 })]);
    expect(result.totals.aiuNano).toBe(5);
  });

  it('畸形值使合计为 null，但保留 token 统计', () => {
    const result = build([event({ aiuNano: 5, input: 100 }), event({ at: 2000, aiuNano: Number.NaN })]);
    expect(result.totals.aiuNano).toBeNull();
    expect(result.totals.tokens.input).toBe(100);
  });
});
