/**
 * @jest-environment node
 */
// info 子代理成本闸纯核心单测：轮末用量提取 / 步级缓存腿汇总 / 拒付文案 / 父线程归集行为
import {
  buildSubagentGateRefusalText,
  extractSubagentGateUsage,
  sumStepCacheTokens,
  sumStepGateUsage,
} from '../subAgentCostGateCore';
import { createCostGateStore, extractGateUsage } from '../costGateCore';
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

/** 价目工厂 */
const price = (overrides: Partial<PetModelPrice> = {}): PetModelPrice => ({
  currency: 'USD',
  providerId: 'prov-a',
  modelId: 'm-1',
  crossProvider: true,
  markupMode: 'none',
  markupValue: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  ...overrides,
});

describe('extractSubagentGateUsage 子代理轮入闸用量提取', () => {
  it('总量有效返回入闸用量（缓存腿非零透传，零腿省略）', () => {
    const usage = extractSubagentGateUsage({
      total: { inputTokens: 1200, outputTokens: 300 },
      cacheReadTokens: 800,
      cacheWriteTokens: 0,
    });
    expect(usage).toEqual({
      inputTokens: 1200,
      outputTokens: 300,
      cacheReadTokens: 800,
    });
  });

  it('总量缺省或全零返回 null 不入账', () => {
    expect(extractSubagentGateUsage({ total: undefined, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeNull();
    expect(extractSubagentGateUsage({ total: {}, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeNull();
    expect(extractSubagentGateUsage({ total: { inputTokens: 0, outputTokens: 0 }, cacheReadTokens: 5, cacheWriteTokens: 0 })).toBeNull();
  });

  it('非有限数值按无效不入账（防脏数据虚增累计）', () => {
    expect(
      extractSubagentGateUsage({
        total: { inputTokens: Number.NaN, outputTokens: 10 },
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBeNull();
  });
});

describe('sumStepCacheTokens 步级缓存腿汇总', () => {
  it('跨步累加缓存读/写（兼容链与主轮提取器一致）', () => {
    const legs = sumStepCacheTokens([
      {
        usage: {
          inputTokens: 100,
          outputTokens: 10,
          inputTokenDetails: { cacheReadTokens: 40, cacheWriteTokens: 5 },
        },
      },
      {
        usage: {
          inputTokens: 200,
          outputTokens: 20,
          cacheReadInputTokens: 60,
          cacheWriteInputTokens: 7,
        },
      },
    ]);
    expect(legs).toEqual({ cacheReadTokens: 100, cacheWriteTokens: 12 });
  });

  it('空步列表/无用量步跳过，返回零腿', () => {
    expect(sumStepCacheTokens([])).toEqual({ cacheReadTokens: 0, cacheWriteTokens: 0 });
    expect(sumStepCacheTokens([{}, { usage: undefined }])).toEqual({ cacheReadTokens: 0, cacheWriteTokens: 0 });
  });
});

describe('sumStepGateUsage 步级用量聚合（totalUsage 不可用兜底）', () => {
  it('跨步累加总量与缓存腿，返回入闸用量', () => {
    const usage = sumStepGateUsage([
      {
        usage: {
          inputTokens: 100,
          outputTokens: 10,
          inputTokenDetails: { cacheReadTokens: 40, cacheWriteTokens: 5 },
        },
      },
      {
        usage: {
          inputTokens: 200,
          outputTokens: 20,
          cacheReadInputTokens: 60,
          cacheWriteInputTokens: 7,
        },
      },
    ]);
    expect(usage).toEqual({
      inputTokens: 300,
      outputTokens: 30,
      cacheReadTokens: 100,
      cacheWriteTokens: 12,
    });
  });

  it('空步列表/全零步返回 null 不入账', () => {
    expect(sumStepGateUsage([])).toBeNull();
    expect(
      sumStepGateUsage([
        { usage: { inputTokens: 0, outputTokens: 0 } },
        {},
      ]),
    ).toBeNull();
  });
});

describe('extractGateUsage 入闸用量提取核（共用）', () => {
  it('有效总量返回入闸用量（缓存腿非零透传，零腿省略）', () => {
    expect(
      extractGateUsage({
        total: { inputTokens: 1200, outputTokens: 300 },
        cacheReadTokens: 800,
        cacheWriteTokens: 0,
      }),
    ).toEqual({ inputTokens: 1200, outputTokens: 300, cacheReadTokens: 800 });
  });

  it('总量缺省/全零/非有限返回 null 不入账', () => {
    expect(extractGateUsage({ total: undefined, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeNull();
    expect(extractGateUsage({ total: { inputTokens: 0, outputTokens: 0 }, cacheReadTokens: 5, cacheWriteTokens: 0 })).toBeNull();
    expect(
      extractGateUsage({
        total: { inputTokens: Number.NaN, outputTokens: 10 },
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBeNull();
  });
});

describe('buildSubagentGateRefusalText 子代理轮拒付文案', () => {
  it('文案说明父会话共享预算耗尽语义并保留原始拦截信息', () => {
    const text = buildSubagentGateRefusalText({
      scope: 'session',
      spent: 1.5,
      budget: 1.2,
      currency: 'USD',
      message: '成本闸拦截：本会话已耗 $1.50，达到会话预算 $1.20，本轮请求未发送。',
    });
    expect(text).toContain('父会话');
    expect(text).toContain('子代理');
    expect(text).toContain('成本闸拦截：本会话已耗 $1.50');
  });
});

describe('子代理用量归集父线程（注入式）', () => {
  it('主轮与子代理轮同父线程 id 入账 → 会话累计为两笔之和，不新增线程键', () => {
    const store = createCostGateStore();
    const pricing = [price({ modelId: 'm-1', input: 1, output: 2 })];
    // info 主轮入账：1M 输入 → $1
    const main = store.recordTurn({
      threadId: 'parent-1',
      modelId: 'm-1',
      usage: { inputTokens: 1_000_000, outputTokens: 0 },
      pricing,
      ctx: ctxUsd,
    });
    expect(main.sessionSpent).toBe(1);
    // info 子代理轮按父线程 id 归集入账：0.5M 输入 → $0.5
    const sub = store.recordTurn({
      threadId: 'parent-1',
      modelId: 'm-1',
      usage: { inputTokens: 500_000, outputTokens: 0 },
      pricing,
      ctx: ctxUsd,
    });
    expect(sub.sessionSpent).toBe(1.5);
    // info 其他线程无累计（未新增线程键的直接证据）
    expect(store.judge('other-thread', { currency: 'USD', sessionBudget: 0.1, dailyBudget: 0 })).toBeUndefined();
  });

  it('预算耗尽后 judge 拒付，子代理拒付文案传导父会话语义', () => {
    const store = createCostGateStore();
    const pricing = [price({ modelId: 'm-1', input: 1, output: 2 })];
    store.recordTurn({
      threadId: 'parent-2',
      modelId: 'm-1',
      usage: { inputTokens: 1_500_000, outputTokens: 0 },
      pricing,
      ctx: ctxUsd,
    });
    const refusal = store.judge('parent-2', { currency: 'USD', sessionBudget: 1.2, dailyBudget: 0 });
    expect(refusal?.scope).toBe('session');
    expect(refusal).toBeDefined();
    const text = buildSubagentGateRefusalText(refusal!);
    expect(text).toContain('父会话');
    expect(text).toContain('$1.50');
  });
});
