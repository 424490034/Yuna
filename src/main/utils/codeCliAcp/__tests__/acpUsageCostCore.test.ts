/**
 * @jest-environment node
 */
// info acpUsageCostCore 测试：usage 快照解析/增量、子代理树过滤与去重、父子成本重合去重

import {
  analyzeAcpSubagentSpend,
  combineAcpSessionTreeCost,
  diffAcpUsage,
  normalizeAcpUsageSnapshot,
  resolveAcpUsageKey,
  type AcpSubagentUsageEvent,
} from '../acpUsageCostCore';

// info 构造子代理用量事件
function event(overrides: Partial<AcpSubagentUsageEvent> = {}): AcpSubagentUsageEvent {
  return {
    at: 1_000,
    id: 'sub-1',
    modelId: 'gpt-x',
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cost: 1,
    purpose: 'subagent',
    ...overrides,
  };
}

describe('normalizeAcpUsageSnapshot', () => {
  it('解析简形状（used/size）与富形状（token 分腿 + 累计成本）', () => {
    const simple = normalizeAcpUsageSnapshot({ used: 100, total: 200_000 }, 10);
    expect(simple).toMatchObject({
      contextUsed: 100,
      contextWindow: 200_000,
      updatedAt: 10,
    });

    const rich = normalizeAcpUsageSnapshot(
      {
        used: 300,
        size: 400_000,
        inputTokens: 1_200,
        outputTokens: 500,
        cacheReadTokens: 700,
        cacheWriteTokens: 100,
        totalTokens: 300,
        cost: { amount: 0.25, currency: 'USD' },
      },
      20,
    );
    expect(rich).toMatchObject({
      contextUsed: 300,
      contextWindow: 400_000,
      inputTokens: 1_200,
      outputTokens: 500,
      cacheReadTokens: 700,
      cacheWriteTokens: 100,
      totalTokens: 300,
      costAmount: 0.25,
      costCurrency: 'USD',
    });
  });

  it('无有效字段或非法成本时返回 null / 忽略成本', () => {
    expect(normalizeAcpUsageSnapshot({}, 1)).toBeNull();
    expect(normalizeAcpUsageSnapshot({ cost: { amount: -1, currency: 'USD' } }, 1)).toBeNull();
    const noCurrency = normalizeAcpUsageSnapshot({ used: 1, cost: { amount: 2 } }, 1);
    expect(noCurrency?.costAmount).toBeUndefined();
  });
});

describe('diffAcpUsage', () => {
  it('累计快照只产出增量；同快照不重复记账', () => {
    const first = normalizeAcpUsageSnapshot(
      { inputTokens: 100, outputTokens: 20, cost: { amount: 0.1, currency: 'USD' } },
      1,
    );
    const second = normalizeAcpUsageSnapshot(
      { inputTokens: 260, outputTokens: 50, cost: { amount: 0.3, currency: 'USD' } },
      2,
    );
    expect(first && second).toBeTruthy();
    const delta = diffAcpUsage(first, second!);
    expect(delta).toEqual({
      inputTokens: 160,
      outputTokens: 30,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costAmount: 0.2,
      costCurrency: 'USD',
    });
    expect(diffAcpUsage(second, second!)).toBeNull();
  });

  it('计数回落视为会话重置：回落值整体入账', () => {
    const prev = normalizeAcpUsageSnapshot({ inputTokens: 900, outputTokens: 100 }, 1);
    const next = normalizeAcpUsageSnapshot({ inputTokens: 50, outputTokens: 10 }, 2);
    expect(diffAcpUsage(prev, next!)).toMatchObject({ inputTokens: 50, outputTokens: 10 });
  });

  it('无历史快照时整份入账', () => {
    const next = normalizeAcpUsageSnapshot(
      { inputTokens: 10, outputTokens: 5, cost: { amount: 0.5, currency: 'CNY' } },
      3,
    );
    expect(diffAcpUsage(null, next!)).toMatchObject({ inputTokens: 10, costAmount: 0.5, costCurrency: 'CNY' });
  });
});

describe('resolveAcpUsageKey', () => {
  it('同一累计快照生成稳定键，不同快照生成不同键', () => {
    const a = normalizeAcpUsageSnapshot({ inputTokens: 10, outputTokens: 5 }, 1)!;
    const b = normalizeAcpUsageSnapshot({ inputTokens: 10, outputTokens: 5 }, 2)!;
    const c = normalizeAcpUsageSnapshot({ inputTokens: 20, outputTokens: 5 }, 2)!;
    expect(resolveAcpUsageKey('t1', a)).toBe(resolveAcpUsageKey('t1', b));
    expect(resolveAcpUsageKey('t1', a)).not.toBe(resolveAcpUsageKey('t1', c));
  });
});

describe('analyzeAcpSubagentSpend', () => {
  it('只计真实子代理：排除主会话与主会话顾问', () => {
    const result = analyzeAcpSubagentSpend([
      event({ id: 'root', kind: 'main', purpose: 'turn', cost: 10, at: 500 }),
      event({ id: 'root-advisor', kind: 'advisor', parentId: 'root', cost: 2, at: 800 }),
      event({ id: 'sub-a', kind: 'subagent', parentId: 'root', cost: 1, at: 1_000 }),
      event({ id: 'sub-b', kind: 'subagent', parentId: 'root', cost: 3, at: 2_000 }),
    ]);
    expect(result.treeCost).toBe(4);
    expect(result.entries.map((entry) => entry.id)).toEqual(['sub-a', 'sub-b']);
    expect(result.overlapCost).toBe(0);
  });

  it('同 usageKey 或同签名重复上报只计一次', () => {
    const result = analyzeAcpSubagentSpend([
      event({ id: 'sub-a', usageKey: 'k1', cost: 1 }),
      event({ id: 'sub-a-replay', usageKey: 'k1', cost: 1 }),
      event({ id: 'sub-a-copy', at: 1_000, inputTokens: 1_000_000, cost: 1 }),
    ]);
    expect(result.treeCost).toBe(1);
    expect(result.entries).toHaveLength(1);
  });

  it('后台子代理成本与父会话轮重合时标记 overlap 并从父报告扣除', () => {
    const result = analyzeAcpSubagentSpend([
      event({ id: 'turn-1', purpose: 'turn', cost: 2, at: 5_000, usageKey: 'same' }),
      event({ id: 'sub-a', purpose: 'subagent', cost: 2, at: 5_000, usageKey: 'same' }),
      event({ id: 'sub-b', purpose: 'subagent', cost: 1, at: 6_000 }),
    ]);
    expect(result.treeCost).toBe(3);
    expect(result.overlapCost).toBe(2);
    // info 父报告已含重合子代理：父自身 5-2=3，树取 max(3,2)=3，合计 6
    const combined = combineAcpSessionTreeCost({
      reportedCost: 5,
      treeCost: result.treeCost,
      overlapCost: result.overlapCost,
    });
    expect(combined).toEqual({ total: 6, own: 3, tree: 3, overlap: 2 });
  });
});

describe('combineAcpSessionTreeCost', () => {
  it('无子代理时等于父会话成本', () => {
    expect(
      combineAcpSessionTreeCost({ reportedCost: 1.5, treeCost: 0, overlapCost: 0 }),
    ).toEqual({ total: 1.5, own: 1.5, tree: 0, overlap: 0 });
  });

  it('父成本缺失时仅计树成本', () => {
    expect(
      combineAcpSessionTreeCost({ reportedCost: null, treeCost: 2, overlapCost: 0 }),
    ).toEqual({ total: 2, own: 0, tree: 2, overlap: 0 });
  });

  it('重合超过树成本时以重合为树下限且父不为负', () => {
    expect(
      combineAcpSessionTreeCost({ reportedCost: 1, treeCost: 0.5, overlapCost: 2 }),
    ).toEqual({ total: 2, own: 0, tree: 2, overlap: 2 });
  });
});
