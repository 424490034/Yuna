/**
 * @jest-environment node
 */
// info 成本闸纯核心单测（X1/X2）：两档预算判定 / 缓存读写作价 / 多币种价目解析 / 预算边界语义
// info 计价口径与本仓轮次单价解析链同源（目录优先、输入去重、缓存读/写独立计价）
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  computeTurnCostUsd,
  createCostGateStore,
  dailyKeyOf,
  formatUsd,
  judgeCostGate,
  parseUsdPriceQuote,
  recordCostGateSpend,
  roundUsd,
  type CostGateBudgets,
  type CostGateSpendState,
} from '../costGateCore';

/** 本地时区构造某日某时刻的时间戳（避免时区假设导致日键断言漂移） */
function localMs(year: number, month: number, day: number, hour = 12): number {
  return new Date(year, month - 1, day, hour, 0, 0).getTime();
}

/** 构造累计器状态（日键缺省取传入时刻，保证单日档命中当天） */
function stateOf(
  partial: Partial<CostGateSpendState>,
  nowMs = localMs(2026, 3, 15),
): CostGateSpendState {
  return {
    sessionSpentUsd: 0,
    dailySpentUsd: 0,
    dailyKey: dailyKeyOf(nowMs),
    ...partial,
  };
}

describe('X1 两档预算判定', () => {
  it('超预算拦截：会话档已耗超出预算返回拒付（scope/budget/中文可操作提示）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 5, dailyBudgetUsd: 0 },
      state: stateOf({ sessionSpentUsd: 6.2 }, nowMs),
      nowMs,
    });
    expect(refusal).toBeDefined();
    expect(refusal?.scope).toBe('session');
    expect(refusal?.budgetUsd).toBe(5);
    expect(refusal?.spentUsd).toBe(6.2);
    expect(refusal?.message).toContain('会话');
    expect(refusal?.message).toContain('$6.20');
  });

  it('预算内放行：已耗低于预算返回 undefined', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 5, dailyBudgetUsd: 2 },
      state: stateOf({ sessionSpentUsd: 4.99, dailySpentUsd: 1.5 }, nowMs),
      nowMs,
    });
    expect(refusal).toBeUndefined();
  });

  it('单日档拦截：当日耗用达预算返回拒付（scope=daily）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 0, dailyBudgetUsd: 10 },
      state: stateOf({ dailySpentUsd: 10.5 }, nowMs),
      nowMs,
    });
    expect(refusal?.scope).toBe('daily');
    expect(refusal?.budgetUsd).toBe(10);
  });

  it('单日档跨日滚动：日键已翻篇则旧耗用不参与判定（放行）', () => {
    const nowMs = localMs(2026, 3, 16);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 0, dailyBudgetUsd: 10 },
      state: {
        sessionSpentUsd: 0,
        dailySpentUsd: 99,
        dailyKey: dailyKeyOf(localMs(2026, 3, 15)),
      },
      nowMs,
    });
    expect(refusal).toBeUndefined();
  });

  it('预算 0=不限：两档均未配置时恒放行（缺省 bit-identical 语义）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 0, dailyBudgetUsd: 0 },
      state: stateOf({ sessionSpentUsd: 999, dailySpentUsd: 999 }, nowMs),
      nowMs,
    });
    expect(refusal).toBeUndefined();
  });
});

describe('X2 预算边界语义（零剩余 / 未裁定拒付 / 舍入统一）', () => {
  it('零剩余视为耗尽：已耗恰等于预算即拒付（非严格大于）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 5, dailyBudgetUsd: 0 },
      state: stateOf({ sessionSpentUsd: 5 }, nowMs),
      nowMs,
    });
    expect(refusal?.scope).toBe('session');
  });

  it('未裁定外部上报无余量则拒付而非放行（余量为 0 或负值均耗尽）', () => {
    const nowMs = localMs(2026, 3, 15);
    for (const remaining of [0, -0.5]) {
      const refusal = judgeCostGate({
        budgets: { sessionBudgetUsd: 0, dailyBudgetUsd: 0 },
        state: stateOf({}, nowMs),
        nowMs,
        externalRemainingUsd: remaining,
      });
      expect(refusal?.scope).toBe('external');
    }
  });

  it('未裁定外部上报有余量则放行（余量大于 0 不误杀）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 0, dailyBudgetUsd: 0 },
      state: stateOf({}, nowMs),
      nowMs,
      externalRemainingUsd: 0.01,
    });
    expect(refusal).toBeUndefined();
  });

  it('舍入统一：浮点尾差不放大余量（0.1+0.2 与 0.3 判耗尽）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { sessionBudgetUsd: 0.3, dailyBudgetUsd: 0 },
      state: stateOf({ sessionSpentUsd: 0.1 + 0.2 }, nowMs),
      nowMs,
    });
    expect(refusal?.scope).toBe('session');
  });

  it('金额统一舍入与展示：roundUsd 四位小数；formatUsd 不足一分显四位', () => {
    expect(roundUsd(0.1 + 0.2)).toBe(0.3);
    expect(roundUsd(4.999999)).toBe(5);
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(1.5)).toBe('$1.50');
    expect(formatUsd(0.009)).toBe('$0.0090');
  });
});

describe('X1 计价（缓存读/写独立计入）', () => {
  it('目录命中：输入去重后缓存读按独立单价计入（glm-5 口径）', () => {
    const resolution = computeTurnCostUsd({
      modelId: 'glm-5',
      usage: {
        // info provider 回报输入总量（含缓存读），目录口径先去重再按输入率计价
        inputTokens: 1_000_000,
        outputTokens: 100_000,
        cacheReadTokens: 800_000,
      },
    });
    // info (200k×1 + 800k×0.2 + 100k×3.2)/1e6 = 0.68
    expect(resolution.priceSource).toBe('catalog');
    expect(resolution.costUsd).toBeCloseTo(0.68, 9);
  });

  it('设置单价表回落：输入去重，缓存读/写按各自单价计入', () => {
    const resolution = computeTurnCostUsd({
      modelId: 'test-model',
      usage: {
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
        cacheReadTokens: 500_000,
        cacheWriteTokens: 100_000,
      },
      prices: {
        'test-model': {
          inputPerMillion: 2,
          outputPerMillion: 4,
          cacheReadPerMillion: 1,
          cacheWritePerMillion: 2,
        },
      },
    });
    // info 输入去重：(1M-500k-100k)×2 + 1M×4 + 500k×1 + 100k×2 = 5.5
    expect(resolution.priceSource).toBe('settings');
    expect(resolution.costUsd).toBeCloseTo(5.5, 9);
  });

  it('未知模型记 0（只统计 token，不放行也不放大耗用）', () => {
    const resolution = computeTurnCostUsd({
      modelId: 'no-such-model',
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
    });
    expect(resolution.priceSource).toBe('unknown');
    expect(resolution.costUsd).toBe(0);
  });

  it('设置表负单价按未登记处理（预算闸不得因负单价虚减耗用）', () => {
    const resolution = computeTurnCostUsd({
      modelId: 'bad-model',
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
      prices: { 'bad-model': { inputPerMillion: -1, outputPerMillion: 4 } },
    });
    expect(resolution.costUsd).toBe(0);
  });
});

describe('X1 多币种价目解析', () => {
  it('显式 usd / 缺省币种 / 大写 USD 均按美元价目解析', () => {
    const base = { inputPerMillion: 1, outputPerMillion: 2 };
    expect(parseUsdPriceQuote({ ...base, currency: 'usd' })).toMatchObject(base);
    expect(parseUsdPriceQuote(base)).toMatchObject(base);
    expect(parseUsdPriceQuote({ ...base, currency: 'USD' })).toMatchObject(base);
  });

  it('非美元价目整体拒绝（美元预算无法裁定非美元价目，金额记 0）', () => {
    expect(
      parseUsdPriceQuote({ inputPerMillion: 1, outputPerMillion: 2, currency: 'cny' }),
    ).toBeNull();
  });

  it('非法数值（缺失/负数/非有限/非对象）整体拒绝', () => {
    expect(parseUsdPriceQuote(null)).toBeNull();
    expect(parseUsdPriceQuote('x')).toBeNull();
    expect(parseUsdPriceQuote({ inputPerMillion: 1 })).toBeNull();
    expect(
      parseUsdPriceQuote({ inputPerMillion: -1, outputPerMillion: 2 }),
    ).toBeNull();
    expect(
      parseUsdPriceQuote({ inputPerMillion: Number.NaN, outputPerMillion: 2 }),
    ).toBeNull();
  });

  it('可选缓存腿校验：非法缓存单价整体拒绝，合法缓存单价保留', () => {
    expect(
      parseUsdPriceQuote({
        inputPerMillion: 1,
        outputPerMillion: 2,
        cacheReadPerMillion: -0.1,
      }),
    ).toBeNull();
    const withCache = parseUsdPriceQuote({
      inputPerMillion: 1,
      outputPerMillion: 2,
      cacheReadPerMillion: 0.1,
      cacheWritePerMillion: 1,
    });
    expect(withCache?.cacheReadPerMillion).toBe(0.1);
    expect(withCache?.cacheWritePerMillion).toBe(1);
  });
});

describe('累计与有态宿主', () => {
  it('recordCostGateSpend：并入成本；≤0 忽略；跨日键翻篇先归零单日档', () => {
    const nowMs = localMs(2026, 3, 15);
    const next = recordCostGateSpend({
      state: stateOf({ sessionSpentUsd: 1, dailySpentUsd: 2 }, nowMs),
      costUsd: 0.5,
      nowMs,
    });
    expect(next.sessionSpentUsd).toBeCloseTo(1.5, 9);
    expect(next.dailySpentUsd).toBeCloseTo(2.5, 9);
    const zero = recordCostGateSpend({ state: next, costUsd: 0, nowMs });
    expect(zero).toEqual(next);
    const rolled = recordCostGateSpend({
      state: next,
      costUsd: 0.3,
      nowMs: localMs(2026, 3, 16),
    });
    expect(rolled.dailySpentUsd).toBeCloseTo(0.3, 9);
    expect(rolled.sessionSpentUsd).toBeCloseTo(1.8, 9);
  });

  it('宿主 judge：未知线程无累计恒放行', () => {
    const store = createCostGateStore();
    expect(
      store.judge('t1', { sessionBudgetUsd: 1, dailyBudgetUsd: 1 }, Date.now()),
    ).toBeUndefined();
  });

  it('宿主 recordTurn：按同链计价并入累计器，快照透出轮次成本与两档累计', () => {
    const store = createCostGateStore();
    const record = store.recordTurn({
      threadId: 't1',
      modelId: 'glm-5',
      usage: { inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 800_000 },
      nowMs: localMs(2026, 3, 15),
    });
    expect(record.turnCostUsd).toBeCloseTo(0.68, 9);
    expect(record.sessionSpentUsd).toBeCloseTo(0.68, 9);
    expect(record.dailySpentUsd).toBeCloseTo(0.68, 9);
    const second = store.recordTurn({
      threadId: 't1',
      modelId: 'glm-5',
      usage: { inputTokens: 1_000_000, outputTokens: 0 },
      nowMs: localMs(2026, 3, 15),
    });
    expect(second.sessionSpentUsd).toBeCloseTo(0.68 + 1, 9);
    expect(
      store.judge('t1', { sessionBudgetUsd: 2, dailyBudgetUsd: 0 }, localMs(2026, 3, 15)),
    ).toBeUndefined();
    expect(
      store.judge('t1', { sessionBudgetUsd: 1.5, dailyBudgetUsd: 0 }, localMs(2026, 3, 15)),
    ).toBeDefined();
  });

  it('宿主容量守卫：超出线程上限淘汰最旧线程（防无界增长）', () => {
    const store = createCostGateStore({ maxThreads: 2 });
    const budgets: CostGateBudgets = { sessionBudgetUsd: 0.1, dailyBudgetUsd: 0 };
    for (const threadId of ['t1', 't2', 't3']) {
      store.recordTurn({
        threadId,
        modelId: 'glm-5',
        usage: { inputTokens: 1_000_000, outputTokens: 0 },
      });
    }
    // info t1 最先写入被淘汰：重新判定视同无累计（放行）
    expect(store.judge('t1', budgets, Date.now())).toBeUndefined();
    expect(store.judge('t3', budgets, Date.now())).toBeDefined();
  });
});
