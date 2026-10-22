/**
 * 规则分桶与配额单测
 *
 * 覆盖：各桶独立预算、三种降级策略、默认预算常量锁定、降级文案可观测。
 */
import {
  resolveRuleBuckets,
  RULE_BUCKET_DEFAULT_BUDGET_RATIO,
  RULE_BUCKET_DEFAULT_TOTAL_BUDGET,
  RULE_BUCKET_KINDS,
  type RuleBucketInput,
} from '../ruleBucketsCore';

/** 构造单条规则输入 */
function makeInput(overrides: Partial<RuleBucketInput> = {}): RuleBucketInput {
  return {
    kind: 'skill',
    source: 'a.md',
    tokens: 100,
    ...overrides,
  };
}

/** 取指定桶的状态 */
function stateOf(
  result: ReturnType<typeof resolveRuleBuckets>,
  kind: RuleBucketInput['kind'],
): { kind: string; budget: number; used: number; overflow: number; count: number; degraded: boolean } {
  const state = result.states.find((item) => item.kind === kind);
  if (!state) {
    throw new Error(`未找到桶状态：${kind}`);
  }
  return state;
}

describe('规则分桶 · 默认预算常量', () => {
  it('各桶默认占比锁定为 30/30/15/15/5/5', () => {
    expect(RULE_BUCKET_DEFAULT_BUDGET_RATIO).toEqual({
      skill: 0.3,
      rule: 0.3,
      'subagent-index': 0.15,
      memory: 0.15,
      knowledge: 0.05,
      other: 0.05,
    });
  });

  it('各桶默认占比合计为 1', () => {
    const sum = RULE_BUCKET_KINDS.reduce(
      (total, kind) => total + RULE_BUCKET_DEFAULT_BUDGET_RATIO[kind],
      0,
    );
    expect(sum).toBeCloseTo(1, 10);
  });

  it('总额外预算缺省为 1000 token', () => {
    expect(RULE_BUCKET_DEFAULT_TOTAL_BUDGET).toBe(1000);
  });

  it('桶种类固定为六类且顺序稳定', () => {
    expect(RULE_BUCKET_KINDS).toEqual([
      'skill',
      'rule',
      'subagent-index',
      'memory',
      'knowledge',
      'other',
    ]);
  });
});

describe('规则分桶 · 各桶独立预算', () => {
  it('缺省按占比切分总额预算', () => {
    const result = resolveRuleBuckets([
      makeInput({ kind: 'skill', tokens: 100 }),
      makeInput({ kind: 'rule', tokens: 100 }),
    ]);
    expect(stateOf(result, 'skill').budget).toBe(300);
    expect(stateOf(result, 'rule').budget).toBe(300);
    expect(result.totalBudget).toBe(600);
  });

  it('某桶超额不影响其它桶', () => {
    const result = resolveRuleBuckets([
      makeInput({ kind: 'skill', source: 'big.md', tokens: 900 }),
      makeInput({ kind: 'rule', source: 'r.md', tokens: 100 }),
    ]);
    expect(stateOf(result, 'skill').degraded).toBe(true);
    expect(stateOf(result, 'rule').degraded).toBe(false);
    expect(stateOf(result, 'rule').used).toBe(100);
  });

  it('条目自带预算优先于占比', () => {
    const result = resolveRuleBuckets([makeInput({ kind: 'skill', tokens: 100, budget: 50 })]);
    expect(stateOf(result, 'skill').budget).toBe(50);
  });

  it('各桶默认预算覆盖占比', () => {
    const result = resolveRuleBuckets([makeInput({ kind: 'skill', tokens: 100 })], {
      defaultBudgets: { skill: 42 },
    });
    expect(stateOf(result, 'skill').budget).toBe(42);
  });

  it('总额预算参数生效', () => {
    const result = resolveRuleBuckets([makeInput({ kind: 'skill', tokens: 100 })], {
      totalBudget: 2000,
    });
    expect(stateOf(result, 'skill').budget).toBe(600);
  });
});

describe('规则分桶 · 降级策略', () => {
  it('trim-oldest 保留靠后的条目', () => {
    const result = resolveRuleBuckets(
      [
        makeInput({ source: 'a', tokens: 100 }),
        makeInput({ source: 'b', tokens: 250 }),
        makeInput({ source: 'c', tokens: 300 }),
      ],
      { defaultBudgets: { skill: 400 } },
    );
    const state = stateOf(result, 'skill');
    expect(state.used).toBe(400);
    expect(state.overflow).toBe(250);
    expect(state.degraded).toBe(true);
    expect(result.accepted.map((item) => item.source)).toEqual(['a', 'c']);
  });

  it('trim-largest 保留 token 小的条目', () => {
    const result = resolveRuleBuckets(
      [
        makeInput({ source: 'a', tokens: 100 }),
        makeInput({ source: 'b', tokens: 250 }),
        makeInput({ source: 'c', tokens: 300 }),
      ],
      { defaultBudgets: { skill: 400 }, strategy: 'trim-largest' },
    );
    const state = stateOf(result, 'skill');
    expect(state.used).toBe(350);
    expect(state.overflow).toBe(300);
    expect(result.accepted.map((item) => item.source)).toEqual(['a', 'b']);
  });

  it('reject-overflow 整桶拒绝且 used 记 0', () => {
    const result = resolveRuleBuckets([makeInput({ source: 'a', tokens: 500 })], {
      strategy: 'reject-overflow',
    });
    const state = stateOf(result, 'skill');
    expect(state.used).toBe(0);
    expect(state.overflow).toBe(500);
    expect(state.count).toBe(0);
    expect(state.degraded).toBe(true);
    expect(result.accepted).toEqual([]);
  });

  it('未超额时不降级且全部接受', () => {
    const result = resolveRuleBuckets([makeInput({ source: 'a', tokens: 120 })]);
    const state = stateOf(result, 'skill');
    expect(state.degraded).toBe(false);
    expect(state.overflow).toBe(0);
    expect(state.count).toBe(1);
    expect(result.degradations).toEqual([]);
  });
});

describe('规则分桶 · 结果可观测', () => {
  it('降级文案含桶名与释放量', () => {
    const result = resolveRuleBuckets([
      makeInput({ source: 'a', tokens: 200 }),
      makeInput({ source: 'b', tokens: 200 }),
    ]);
    expect(stateOf(result, 'skill').overflow).toBe(200);
    expect(result.degradations).toHaveLength(1);
    expect(result.degradations[0]).toContain('skill');
    expect(result.degradations[0]).toContain('200');
  });

  it('接受条目按输入顺序输出', () => {
    const result = resolveRuleBuckets([
      makeInput({ source: 'a', tokens: 10 }),
      makeInput({ source: 'b', tokens: 20 }),
      makeInput({ source: 'c', tokens: 30 }),
    ]);
    expect(result.accepted).toEqual([
      { kind: 'skill', source: 'a', tokens: 10 },
      { kind: 'skill', source: 'b', tokens: 20 },
      { kind: 'skill', source: 'c', tokens: 30 },
    ]);
  });

  it('总量口径与各桶累加一致', () => {
    const result = resolveRuleBuckets([
      makeInput({ kind: 'skill', source: 'a', tokens: 500 }),
      makeInput({ kind: 'rule', source: 'b', tokens: 100 }),
    ]);
    expect(result.totalUsed).toBe(
      result.states.reduce((total, state) => total + state.used, 0),
    );
    expect(result.overflow).toBe(
      result.states.reduce((total, state) => total + state.overflow, 0),
    );
  });

  it('空输入返回空结果', () => {
    const result = resolveRuleBuckets([]);
    expect(result.states).toEqual([]);
    expect(result.accepted).toEqual([]);
    expect(result.totalBudget).toBe(0);
    expect(result.totalUsed).toBe(0);
    expect(result.overflow).toBe(0);
    expect(result.degradations).toEqual([]);
  });
});
