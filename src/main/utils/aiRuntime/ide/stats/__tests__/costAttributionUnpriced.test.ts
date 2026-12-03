/**
 * @jest-environment node
 */
// info 成本缺价语义：录入无价目为未知（unpriced），显式 0 价为免费（priced），聚合不混算

import { attributeCosts, type ModelPrice } from '../costAttributionCore';
import { buildCostDashboard } from '../costDashboardCore';
import type { CostDashboardEvent } from '../costDashboardTypes';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../../petDesktop/petSettings';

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

/** 设置价目构造 */
function price(overrides: Partial<PetModelPrice> = {}): PetModelPrice {
  return {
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
  };
}

/** 看板事件构造 */
function event(overrides: Partial<CostDashboardEvent> = {}): CostDashboardEvent {
  return {
    at: 1000,
    modelId: 'zzz-unpriced-model-000',
    providerId: 'prov-a',
    input: 1000,
    output: 100,
    cacheRead: 0,
    cacheWrite: 0,
    purpose: 'turn',
    ...overrides,
  };
}

/** 构建看板 */
function build(events: CostDashboardEvent[], pricing: PetModelPrice[] = []): ReturnType<typeof buildCostDashboard> {
  return buildCostDashboard({ events, fromMs: 0, toMs: Number.MAX_SAFE_INTEGER, pricing, ctx });
}

describe('成本归因缺价语义', () => {
  it('无单价记为缺价、金额为 0，不当作免费已定价', () => {
    const result = attributeCosts([{ modelId: 'missing', inputTokens: 100 }], {});
    expect(result.total.unpricedRequests).toBe(1);
    expect(result.total.pricedRequests).toBe(0);
    expect(result.total.cost).toBe(0);
    expect(result.byModel[0]).toMatchObject({ unpricedRequests: 1, pricedRequests: 0 });
  });

  it('显式 0 单价为免费但已定价', () => {
    const zero: ModelPrice = { inputPerMillion: 0, outputPerMillion: 0 };
    const result = attributeCosts([{ modelId: 'free', inputTokens: 100 }], { free: zero });
    expect(result.total.pricedRequests).toBe(1);
    expect(result.total.unpricedRequests).toBe(0);
    expect(result.total.cost).toBe(0);
  });

  it('解析器返回 0 视为已定价', () => {
    const result = attributeCosts([{ modelId: 'missing', inputTokens: 1 }], {}, {
      costResolver: () => 0,
    });
    expect(result.total.pricedRequests).toBe(1);
    expect(result.total.unpricedRequests).toBe(0);
  });

  it('混合样本分别计数，不互相污染', () => {
    const result = attributeCosts(
      [
        { modelId: 'priced', inputTokens: 1_000_000 },
        { modelId: 'missing', inputTokens: 1_000_000 },
      ],
      { priced: { inputPerMillion: 1, outputPerMillion: 0 } },
    );
    expect(result.total.pricedRequests).toBe(1);
    expect(result.total.unpricedRequests).toBe(1);
    expect(result.total.cost).toBe(1);
  });
});

describe('成本看板缺价语义', () => {
  it('无价目事件标记为缺价', () => {
    const result = build([event()]);
    expect(result.totals.unpricedTurnCount).toBe(1);
    expect(result.totals.pricedTurnCount).toBe(0);
    expect(result.details[0]?.unpriced).toBe(true);
    expect(result.byAgentType[0]?.unpricedTurnCount).toBe(1);
  });

  it('显式 0 价目事件为免费但已定价', () => {
    const result = build(
      [event({ modelId: 'free-model' })],
      [price({ modelId: 'free-model', input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })],
    );
    expect(result.totals.pricedTurnCount).toBe(1);
    expect(result.totals.unpricedTurnCount).toBe(0);
    expect(result.totals.total).toBe(0);
    expect(result.details[0]?.unpriced).toBe(false);
  });
});
