/**
 * 判官成本门接线 — 拒绝映射 / 成功记账 / 未知价目兜底
 */
import { createThreadJudgeCostGate } from '../judgeCostGate';
import type { CostGateStore } from '../costGateCore';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../../petDesktop/petSettings';

/** 峰谷上下文替身（关闭峰谷，统一美元） */
const CTX: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 7,
};

/** 已知价目替身（1 美元/百万输入，2 美元/百万输出） */
const PRICE: PetModelPrice = {
  currency: 'USD',
  providerId: 'test',
  modelId: 'judge-a',
  crossProvider: true,
  markupMode: 'none',
  markupValue: 0,
  input: 1,
  output: 2,
  cacheRead: 0,
  cacheWrite: 0,
};

/** 成本闸宿主测试替身 */
function createStore(): {
  store: CostGateStore;
  judge: jest.Mock;
  recordTurn: jest.Mock;
  recordCost: jest.Mock;
} {
  const judge = jest.fn().mockReturnValue(undefined);
  const recordTurn = jest.fn().mockReturnValue({
    turnCost: 0.01,
    currency: 'USD',
    priceSource: 'settings',
    sessionSpent: 0.01,
    dailySpent: 0.01,
  });
  const recordCost = jest.fn();
  const store: CostGateStore = { judge, recordTurn, recordCost };
  return { store, judge, recordTurn, recordCost };
}

describe('判官成本门接线', () => {
  it('宿主拒付时映射为判官成本门拒付结论', () => {
    const { store, judge } = createStore();
    judge.mockReturnValue({
      scope: 'session',
      spent: 1,
      budget: 1,
      currency: 'USD',
      message: '预算耗尽',
    });
    const gate = createThreadJudgeCostGate({
      threadId: 't1',
      budgets: { currency: 'USD', sessionBudget: 1, dailyBudget: 0 },
      pricing: [PRICE],
      ctx: CTX,
      store,
      now: () => 123,
    });
    const refusal = gate.admit({ candidateId: 'judge-a', attempt: 1 });
    expect(refusal).toEqual({
      scope: 'session',
      spent: 1,
      budget: 1,
      currency: 'USD',
      message: '预算耗尽',
    });
    expect(judge).toHaveBeenCalledWith(
      't1',
      { currency: 'USD', sessionBudget: 1, dailyBudget: 0 },
      123,
      7,
    );
  });

  it('宿主放行时不产生拒付结论', () => {
    const { store } = createStore();
    const gate = createThreadJudgeCostGate({
      threadId: 't1',
      budgets: { currency: 'USD', sessionBudget: 1, dailyBudget: 0 },
      pricing: [PRICE],
      ctx: CTX,
      store,
    });
    expect(gate.admit({ candidateId: 'judge-a', attempt: 1 })).toBeUndefined();
  });

  it('已知价目成功记账走 recordTurn（模型 id + usage）', () => {
    const { store, recordTurn, recordCost } = createStore();
    const gate = createThreadJudgeCostGate({
      threadId: 't1',
      budgets: { currency: 'USD', sessionBudget: 1, dailyBudget: 0 },
      pricing: [PRICE],
      ctx: CTX,
      store,
    });
    gate.record({
      candidateId: 'judge-a',
      attempt: 1,
      usage: { inputTokens: 10, outputTokens: 2 },
    });
    expect(recordTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: 't1',
        modelId: 'judge-a',
        usage: { inputTokens: 10, outputTokens: 2 },
      }),
    );
    expect(recordCost).not.toHaveBeenCalled();
  });

  it('未知价目按单次兜底成本记账（可配置）', () => {
    const { store, recordTurn, recordCost } = createStore();
    const gate = createThreadJudgeCostGate({
      threadId: 't1',
      budgets: { currency: 'USD', sessionBudget: 1, dailyBudget: 0 },
      pricing: [],
      ctx: CTX,
      store,
      fallbackCostPerCall: 0.002,
    });
    gate.record({
      candidateId: 'judge-unknown',
      attempt: 1,
      usage: { inputTokens: 10, outputTokens: 2 },
    });
    expect(recordTurn).not.toHaveBeenCalled();
    expect(recordCost).toHaveBeenCalledWith({
      threadId: 't1',
      cost: 0.002,
      currency: 'USD',
      nowMs: expect.any(Number),
    });
  });

  it('无 usage 时不记账（失败尝试不虚增累计器）', () => {
    const { store, recordTurn, recordCost } = createStore();
    const gate = createThreadJudgeCostGate({
      threadId: 't1',
      budgets: { currency: 'USD', sessionBudget: 1, dailyBudget: 0 },
      pricing: [PRICE],
      ctx: CTX,
      store,
      fallbackCostPerCall: 0.002,
    });
    gate.record({ candidateId: 'judge-a', attempt: 1 });
    expect(recordTurn).not.toHaveBeenCalled();
    expect(recordCost).not.toHaveBeenCalled();
  });
});
