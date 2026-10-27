/**
 * 规则分类漏斗单测
 *
 * 覆盖：类目分桶（类目→条目集）、类目级预算上限、四种降级策略、
 * 降级文案可观测、接受/降级条目全局输入序、旧配额死参数已删除。
 */
import * as ruleBucketsModule from '../ruleBucketsCore';
import {
  resolveRuleBuckets,
  RULE_BUCKET_KINDS,
  type RuleBucketCategory,
  type RuleBucketInput,
  type RuleBucketResult,
} from '../ruleBucketsCore';

/** 构造单条漏斗输入（payload 为来源标识，便于断言透传） */
function makeInput(overrides: Partial<RuleBucketInput<string>> = {}): RuleBucketInput<string> {
  return {
    kind: 'rule',
    source: 'a.md',
    tokens: 100,
    payload: 'a.md',
    ...overrides,
  };
}

/** 取指定类目的漏斗结果 */
function categoryOf(
  result: RuleBucketResult<string>,
  kind: RuleBucketInput<string>['kind'],
): RuleBucketCategory<string> {
  const category = result.categories.find((item) => item.kind === kind);
  if (!category) {
    throw new Error(`未找到类目结果：${kind}`);
  }
  return category;
}

describe('规则漏斗 · 类目分桶', () => {
  it('多类目输入产出类目→条目集且类目顺序稳定', () => {
    const result = resolveRuleBuckets<string>([
      makeInput({ kind: 'memory', source: 'm1', payload: 'm1' }),
      makeInput({ kind: 'skill', source: 's1', payload: 's1' }),
      makeInput({ kind: 'rule', source: 'r1', payload: 'r1' }),
      makeInput({ kind: 'skill', source: 's2', payload: 's2' }),
    ]);
    expect(result.categories.map((c) => c.kind)).toEqual(['skill', 'rule', 'memory']);
    expect(categoryOf(result, 'skill').entries).toEqual(['s1', 's2']);
    expect(categoryOf(result, 'rule').entries).toEqual(['r1']);
    expect(categoryOf(result, 'memory').entries).toEqual(['m1']);
    expect(RULE_BUCKET_KINDS).toEqual([
      'skill',
      'rule',
      'subagent-index',
      'memory',
      'knowledge',
      'other',
    ]);
  });

  it('接受条目按输入顺序透传 payload', () => {
    const result = resolveRuleBuckets<string>([
      makeInput({ source: 'a', payload: 'a', tokens: 10 }),
      makeInput({ source: 'b', payload: 'b', tokens: 20 }),
      makeInput({ source: 'c', payload: 'c', tokens: 30 }),
    ]);
    expect(result.accepted).toEqual(['a', 'b', 'c']);
    expect(result.demoted).toEqual([]);
  });

  it('空输入返回空漏斗', () => {
    const result = resolveRuleBuckets<string>([]);
    expect(result.categories).toEqual([]);
    expect(result.accepted).toEqual([]);
    expect(result.demoted).toEqual([]);
    expect(result.degradations).toEqual([]);
    expect(result.totalUsed).toBe(0);
    expect(result.overflow).toBe(0);
  });

  it('demoted 与 accepted 不重叠且并集为全量输入', () => {
    const inputs = [
      makeInput({ source: 'a', payload: 'a' }),
      makeInput({ source: 'b', payload: 'b' }),
      makeInput({ source: 'c', payload: 'c' }),
    ];
    const result = resolveRuleBuckets<string>(inputs, {
      defaultBudgets: { rule: 150 },
      strategy: 'trim-newest',
    });
    expect(result.accepted).toEqual(['a']);
    expect(result.demoted).toEqual(['b', 'c']);
    expect([...result.accepted, ...result.demoted]).toEqual(inputs.map((i) => i.payload));
  });
});

describe('规则漏斗 · 类目级预算', () => {
  it('未配置类目预算时不设上限全量接受', () => {
    const result = resolveRuleBuckets<string>([
      makeInput({ source: 'a', payload: 'a', tokens: 5000 }),
    ]);
    const category = categoryOf(result, 'rule');
    expect(category.budget).toBeNull();
    expect(category.degraded).toBe(false);
    expect(category.entries).toEqual(['a']);
    expect(result.degradations).toEqual([]);
  });

  it('defaultBudgets 类目上限生效并超额降级', () => {
    const result = resolveRuleBuckets<string>(
      [
        makeInput({ source: 'a', payload: 'a' }),
        makeInput({ source: 'b', payload: 'b' }),
        makeInput({ kind: 'memory', source: 'm', payload: 'm' }),
      ],
      { defaultBudgets: { rule: 150 } },
    );
    const ruleCategory = categoryOf(result, 'rule');
    expect(ruleCategory.budget).toBe(150);
    expect(ruleCategory.used).toBe(100);
    expect(ruleCategory.overflow).toBe(100);
    expect(ruleCategory.degraded).toBe(true);
    // info 未配置预算的 memory 类目不受影响
    expect(categoryOf(result, 'memory').budget).toBeNull();
    expect(categoryOf(result, 'memory').degraded).toBe(false);
  });

  it('条目自带预算优先于类目默认', () => {
    const result = resolveRuleBuckets<string>(
      [makeInput({ source: 'a', payload: 'a', tokens: 100, budget: 50 })],
      { defaultBudgets: { rule: 400 } },
    );
    expect(categoryOf(result, 'rule').budget).toBe(50);
  });

  it('类目预算为 0 时该类目条目全量降级', () => {
    const result = resolveRuleBuckets<string>(
      [makeInput({ source: 'a', payload: 'a' })],
      { defaultBudgets: { rule: 0 } },
    );
    const category = categoryOf(result, 'rule');
    expect(category.used).toBe(0);
    expect(category.count).toBe(0);
    expect(category.degraded).toBe(true);
    expect(result.accepted).toEqual([]);
    expect(result.demoted).toEqual(['a']);
  });

  it('总额口径与各类目累加一致', () => {
    const result = resolveRuleBuckets<string>([
      makeInput({ kind: 'skill', source: 'a', payload: 'a', tokens: 500 }),
      makeInput({ kind: 'rule', source: 'b', payload: 'b', tokens: 100 }),
    ]);
    expect(result.totalUsed).toBe(
      result.categories.reduce((total, category) => total + category.used, 0),
    );
    expect(result.overflow).toBe(
      result.categories.reduce((total, category) => total + category.overflow, 0),
    );
  });
});

describe('规则漏斗 · 降级策略', () => {
  const threeInputs = [
    makeInput({ source: 'a', payload: 'a', tokens: 100 }),
    makeInput({ source: 'b', payload: 'b', tokens: 250 }),
    makeInput({ source: 'c', payload: 'c', tokens: 300 }),
  ];

  it('trim-newest 保留靠前条目（缺省类目级上限下消费方常用）', () => {
    const result = resolveRuleBuckets<string>(threeInputs, {
      defaultBudgets: { rule: 400 },
      strategy: 'trim-newest',
    });
    expect(result.accepted).toEqual(['a', 'b']);
    expect(categoryOf(result, 'rule').overflow).toBe(300);
  });

  it('trim-largest 保留 token 小的条目', () => {
    const result = resolveRuleBuckets<string>(threeInputs, {
      defaultBudgets: { rule: 400 },
      strategy: 'trim-largest',
    });
    expect(result.accepted).toEqual(['a', 'b']);
    expect(categoryOf(result, 'rule').used).toBe(350);
  });

  it('reject-overflow 整类目拒绝且 used 记 0', () => {
    const result = resolveRuleBuckets<string>(
      [makeInput({ source: 'a', payload: 'a', tokens: 500 })],
      { strategy: 'reject-overflow', defaultBudgets: { rule: 400 } },
    );
    const category = categoryOf(result, 'rule');
    expect(category.used).toBe(0);
    expect(category.overflow).toBe(500);
    expect(category.count).toBe(0);
    expect(result.accepted).toEqual([]);
    expect(result.demoted).toEqual(['a']);
  });

  it('未超额时不降级且全部接受', () => {
    const result = resolveRuleBuckets<string>(
      [makeInput({ source: 'a', payload: 'a', tokens: 120 })],
      { defaultBudgets: { rule: 200 } },
    );
    const category = categoryOf(result, 'rule');
    expect(category.degraded).toBe(false);
    expect(category.overflow).toBe(0);
    expect(category.count).toBe(1);
    expect(result.degradations).toEqual([]);
  });
});

describe('规则漏斗 · 降级文案可观测', () => {
  it('降级文案含类目名与超额量', () => {
    const result = resolveRuleBuckets<string>(
      [
        makeInput({ source: 'a', payload: 'a', tokens: 200 }),
        makeInput({ source: 'b', payload: 'b', tokens: 200 }),
      ],
      { defaultBudgets: { rule: 200 }, strategy: 'trim-newest' },
    );
    expect(result.degradations).toHaveLength(1);
    expect(result.degradations[0]).toContain('rule');
    expect(result.degradations[0]).toContain('200');
  });
});

describe('规则漏斗 · 旧配额死参数删除', () => {
  it('占比表与总额预算缺省常量已删除', () => {
    const mod = ruleBucketsModule as Record<string, unknown>;
    expect(mod.RULE_BUCKET_DEFAULT_BUDGET_RATIO).toBeUndefined();
    expect(mod.RULE_BUCKET_DEFAULT_TOTAL_BUDGET).toBeUndefined();
  });
});
