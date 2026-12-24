/**
 * @jest-environment node
 */
// info 成本闸纯核心单测：两档预算判定 / 币种换算 / 缓存读写作价 / 有态宿主
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  computeTurnCost,
  createCostGateStore,
  dailyKeyOf,
  formatMoney,
  isLocalLlmCostGateExempt,
  judgeCostGate,
  recordCostGateSpend,
  roundMoney,
  type CostGateBudgets,
  type CostGateSpendState,
} from '../costGateCore';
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

/** 本地时区构造某日某时刻的时间戳（避免时区假设导致日键断言漂移） */
function localMs(year: number, month: number, day: number, hour = 12): number {
  return new Date(year, month - 1, day, hour, 0, 0).getTime();
}

/** 构造累计器状态（日键缺省取传入时刻，保证单日档命中当天） */
function stateOf(
  partial: Partial<CostGateSpendState>,
  nowMs = localMs(2026, 3, 15)
): CostGateSpendState {
  return {
    currency: 'USD',
    sessionSpent: 0,
    dailySpent: 0,
    dailyKey: dailyKeyOf(nowMs),
    ...partial,
  };
}

/** 价目工厂 */
const price = (overrides: Partial<PetModelPrice> = {}): PetModelPrice => ({
  currency: 'USD',
  providerId: 'prov-a',
  modelId: 'test-model',
  crossProvider: true,
  markupMode: 'none',
  markupValue: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  ...overrides,
});

describe('两档预算判定', () => {
  it('超预算拦截：会话档已耗超出预算返回拒付（scope/budget/中文可操作提示）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { currency: 'USD', sessionBudget: 5, dailyBudget: 0 },
      state: stateOf({ sessionSpent: 6.2 }, nowMs),
      nowMs,
    });
    expect(refusal).toBeDefined();
    expect(refusal?.scope).toBe('session');
    expect(refusal?.budget).toBe(5);
    expect(refusal?.spent).toBe(6.2);
    expect(refusal?.currency).toBe('USD');
    expect(refusal?.message).toContain('会话');
    expect(refusal?.message).toContain('$6.20');
  });

  it('预算内放行：已耗低于预算返回 undefined', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { currency: 'USD', sessionBudget: 5, dailyBudget: 2 },
      state: stateOf({ sessionSpent: 4.99, dailySpent: 1.5 }, nowMs),
      nowMs,
    });
    expect(refusal).toBeUndefined();
  });

  it('单日档拦截：当日耗用达预算返回拒付（scope=daily）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { currency: 'USD', sessionBudget: 0, dailyBudget: 10 },
      state: stateOf({ dailySpent: 10.5 }, nowMs),
      nowMs,
    });
    expect(refusal?.scope).toBe('daily');
    expect(refusal?.budget).toBe(10);
  });

  it('单日档跨日滚动：日键已翻篇则旧耗用不参与判定（放行）', () => {
    const nowMs = localMs(2026, 3, 16);
    const refusal = judgeCostGate({
      budgets: { currency: 'USD', sessionBudget: 0, dailyBudget: 10 },
      state: {
        currency: 'USD',
        sessionSpent: 0,
        dailySpent: 99,
        dailyKey: dailyKeyOf(localMs(2026, 3, 15)),
      },
      nowMs,
    });
    expect(refusal).toBeUndefined();
  });

  it('预算 0=不限：两档均未配置时恒放行', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { currency: 'USD', sessionBudget: 0, dailyBudget: 0 },
      state: stateOf({ sessionSpent: 999, dailySpent: 999 }, nowMs),
      nowMs,
    });
    expect(refusal).toBeUndefined();
  });

  it('币种不一致时按汇率换算已消费金额', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { currency: 'CNY', sessionBudget: 6.6693, dailyBudget: 0 },
      state: stateOf({ currency: 'USD', sessionSpent: 1 }, nowMs),
      nowMs,
      usdToCny: 6.6693,
    });
    expect(refusal?.scope).toBe('session');
    expect(refusal?.currency).toBe('CNY');
    expect(refusal?.message).toContain('¥6.67');
  });
});

describe('预算边界语义（零剩余 / 未裁定拒付 / 舍入统一）', () => {
  it('零剩余视为耗尽：已耗恰等于预算即拒付（非严格大于）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { currency: 'USD', sessionBudget: 5, dailyBudget: 0 },
      state: stateOf({ sessionSpent: 5 }, nowMs),
      nowMs,
    });
    expect(refusal?.scope).toBe('session');
  });

  it('未裁定外部上报无余量则拒付而非放行（余量为 0 或负值均耗尽）', () => {
    const nowMs = localMs(2026, 3, 15);
    for (const remaining of [0, -0.5]) {
      const refusal = judgeCostGate({
        budgets: { currency: 'USD', sessionBudget: 0, dailyBudget: 0 },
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
      budgets: { currency: 'USD', sessionBudget: 0, dailyBudget: 0 },
      state: stateOf({}, nowMs),
      nowMs,
      externalRemainingUsd: 0.01,
    });
    expect(refusal).toBeUndefined();
  });

  it('舍入统一：浮点尾差不放大余量（0.1+0.2 与 0.3 判耗尽）', () => {
    const nowMs = localMs(2026, 3, 15);
    const refusal = judgeCostGate({
      budgets: { currency: 'USD', sessionBudget: 0.3, dailyBudget: 0 },
      state: stateOf({ sessionSpent: 0.1 + 0.2 }, nowMs),
      nowMs,
    });
    expect(refusal?.scope).toBe('session');
  });

  it('金额统一舍入与展示：roundMoney 四位小数；formatMoney 不足一分显四位', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(4.999999)).toBe(5);
    expect(formatMoney(0, 'USD')).toBe('$0.00');
    expect(formatMoney(1.5, 'USD')).toBe('$1.50');
    expect(formatMoney(0.009, 'USD')).toBe('$0.0090');
    expect(formatMoney(1.5, 'CNY')).toBe('¥1.50');
  });
});

describe('轮次计价（缓存读/写独立计入）', () => {
  it('目录命中：输入去重后缓存读按独立单价计入（glm-5 口径）', () => {
    const resolution = computeTurnCost({
      modelId: 'glm-5',
      usage: {
        inputTokens: 1_000_000,
        outputTokens: 100_000,
        cacheReadTokens: 800_000,
      },
      pricing: [],
      ctx: ctxUsd,
    });
    // info (200k×1 + 800k×0.2 + 100k×3.2)/1e6 = 0.68
    expect(resolution.priceSource).toBe('catalog');
    expect(resolution.cost).toBeCloseTo(0.68, 9);
  });

  it('设置价目优先：输入去重，缓存读/写按各自单价计入', () => {
    const resolution = computeTurnCost({
      modelId: 'test-model',
      usage: {
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
        cacheReadTokens: 500_000,
        cacheWriteTokens: 100_000,
      },
      pricing: [
        price({ input: 2, output: 4, cacheRead: 1, cacheWrite: 2 }),
      ],
      ctx: ctxUsd,
    });
    // info 输入去重：(1M-500k-100k)×2 + 1M×4 + 500k×1 + 100k×2 = 5.5
    expect(resolution.priceSource).toBe('settings');
    expect(resolution.cost).toBeCloseTo(5.5, 9);
  });

  it('人民币价目按全局美元换算', () => {
    const resolution = computeTurnCost({
      modelId: 'test-model',
      usage: { inputTokens: 1_000_000, outputTokens: 0 },
      pricing: [price({ currency: 'CNY', input: 6.6693 })],
      ctx: ctxUsd,
    });
    expect(resolution.currency).toBe('USD');
    expect(resolution.cost).toBeCloseTo(1, 9);
  });

  it('未知模型记 0（只统计 token，不放行也不放大耗用）', () => {
    const resolution = computeTurnCost({
      modelId: 'no-such-model',
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
      pricing: [],
      ctx: ctxUsd,
    });
    expect(resolution.priceSource).toBe('unknown');
    expect(resolution.cost).toBe(0);
  });

  it('设置表负单价按 0 处理（预算闸不得因负单价虚减耗用）', () => {
    const resolution = computeTurnCost({
      modelId: 'bad-model',
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
      pricing: [price({ modelId: 'bad-model', input: -1, output: 4 })],
      ctx: ctxUsd,
    });
    expect(resolution.cost).toBe(4);
  });
});

describe('累计与有态宿主', () => {
  it('recordCostGateSpend：并入成本；≤0 忽略；跨日键翻篇先归零单日档', () => {
    const nowMs = localMs(2026, 3, 15);
    const next = recordCostGateSpend({
      state: stateOf({ sessionSpent: 1, dailySpent: 2 }, nowMs),
      cost: 0.5,
      nowMs,
    });
    expect(next.sessionSpent).toBeCloseTo(1.5, 9);
    expect(next.dailySpent).toBeCloseTo(2.5, 9);
    const zero = recordCostGateSpend({ state: next, cost: 0, nowMs });
    expect(zero).toEqual(next);
    const rolled = recordCostGateSpend({
      state: next,
      cost: 0.3,
      nowMs: localMs(2026, 3, 16),
    });
    expect(rolled.dailySpent).toBeCloseTo(0.3, 9);
    expect(rolled.sessionSpent).toBeCloseTo(1.8, 9);
  });

  it('宿主 judge：未知线程无累计恒放行', () => {
    const store = createCostGateStore();
    expect(
      store.judge('t1', { currency: 'USD', sessionBudget: 1, dailyBudget: 1 }, Date.now())
    ).toBeUndefined();
  });

  it('宿主 recordTurn：按同链计价并入累计器，快照透出轮次成本与两档累计', () => {
    const store = createCostGateStore();
    const record = store.recordTurn({
      threadId: 't1',
      modelId: 'glm-5',
      usage: { inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 800_000 },
      pricing: [],
      ctx: ctxUsd,
      nowMs: localMs(2026, 3, 15),
    });
    expect(record.turnCost).toBeCloseTo(0.68, 9);
    expect(record.sessionSpent).toBeCloseTo(0.68, 9);
    expect(record.dailySpent).toBeCloseTo(0.68, 9);
    const second = store.recordTurn({
      threadId: 't1',
      modelId: 'glm-5',
      usage: { inputTokens: 1_000_000, outputTokens: 0 },
      pricing: [],
      ctx: ctxUsd,
      nowMs: localMs(2026, 3, 15),
    });
    expect(second.sessionSpent).toBeCloseTo(0.68 + 1, 9);
    expect(
      store.judge(
        't1',
        { currency: 'USD', sessionBudget: 2, dailyBudget: 0 },
        localMs(2026, 3, 15)
      )
    ).toBeUndefined();
    expect(
      store.judge(
        't1',
        { currency: 'USD', sessionBudget: 1.5, dailyBudget: 0 },
        localMs(2026, 3, 15)
      )
    ).toBeDefined();
  });

  it('宿主 recordTurn：同一 usageKey 重复结算只计一次，重复快照标记 duplicate', () => {
    const store = createCostGateStore();
    const input = {
      threadId: 't-dedup',
      modelId: 'test-model',
      usage: { inputTokens: 1_000_000, outputTokens: 0 },
      pricing: [price({ input: 1 })],
      ctx: ctxUsd,
    };
    const first = store.recordTurn({ ...input, usageKey: 'subagent:ta-1#round-1' });
    expect(first.duplicate).toBeUndefined();
    expect(first.sessionSpent).toBe(1);
    const second = store.recordTurn({ ...input, usageKey: 'subagent:ta-1#round-1' });
    expect(second.duplicate).toBe(true);
    expect(second.turnCost).toBe(0);
    expect(second.sessionSpent).toBe(1);
    // info 下一次真正的新用量继续累加
    const third = store.recordTurn({ ...input, usageKey: 'subagent:ta-1#round-2' });
    expect(third.duplicate).toBeUndefined();
    expect(third.sessionSpent).toBe(2);
  });

  it('宿主 recordTurn：失败/中止补账与新用量同键不双计（补账路径可安全重入）', () => {
    const store = createCostGateStore();
    const failedUsage = { inputTokens: 500_000, outputTokens: 0 };
    const first = store.recordTurn({
      threadId: 't-abort',
      modelId: 'test-model',
      usage: failedUsage,
      pricing: [price({ input: 1, output: 1 })],
      ctx: ctxUsd,
      usageKey: 'subagent:ta-2#round-1',
    });
    const replay = store.recordTurn({
      threadId: 't-abort',
      modelId: 'test-model',
      usage: failedUsage,
      pricing: [price({ input: 1, output: 1 })],
      ctx: ctxUsd,
      usageKey: 'subagent:ta-2#round-1',
    });
    expect(first.sessionSpent).toBeCloseTo(0.5, 9);
    expect(replay.duplicate).toBe(true);
    expect(replay.sessionSpent).toBeCloseTo(first.sessionSpent, 9);
  });

  it('宿主 recordTurn：去重键按线程隔离，父子会话同键各自入账', () => {
    const store = createCostGateStore();
    const base = {
      modelId: 'test-model',
      usage: { inputTokens: 1_000_000, outputTokens: 0 },
      pricing: [price({ input: 1 })],
      ctx: ctxUsd,
      usageKey: 'round-1',
    };
    const parent = store.recordTurn({ ...base, threadId: 'parent-1' });
    const child = store.recordTurn({ ...base, threadId: 'child-1' });
    expect(parent.duplicate).toBeUndefined();
    expect(child.duplicate).toBeUndefined();
    expect(parent.sessionSpent).toBe(1);
    expect(child.sessionSpent).toBe(1);
  });

  it('宿主容量守卫：超出线程上限淘汰最旧线程（防无界增长）', () => {
    const store = createCostGateStore({ maxThreads: 2 });
    const budgets: CostGateBudgets = { currency: 'USD', sessionBudget: 0.1, dailyBudget: 0 };
    for (const threadId of ['t1', 't2', 't3']) {
      store.recordTurn({
        threadId,
        modelId: 'glm-5',
        usage: { inputTokens: 1_000_000, outputTokens: 0 },
        pricing: [],
        ctx: ctxUsd,
      });
    }
    // info t1 最先写入被淘汰：重新判定视同无累计（放行）
    expect(store.judge('t1', budgets, Date.now())).toBeUndefined();
    expect(store.judge('t3', budgets, Date.now())).toBeDefined();
  });
});

describe('本地 LLM 成本闸豁免', () => {
  it('local-llm 模型地址与保留 providerId 均豁免；普通模型不豁免', () => {
    expect(
      isLocalLlmCostGateExempt({
        modelId: 'local-llm:qwen2.5-0.5b-instruct:q4_k_m',
        providerKey: 'custom',
      }),
    ).toBe(true);
    expect(
      isLocalLlmCostGateExempt({
        modelId: 'qwen2.5',
        providerKey: 'local-llm',
      }),
    ).toBe(true);
    expect(
      isLocalLlmCostGateExempt({
        modelId: 'glm-5.3-flash',
        providerKey: 'ocp-custom',
      }),
    ).toBe(false);
    expect(isLocalLlmCostGateExempt({})).toBe(false);
  });
});
