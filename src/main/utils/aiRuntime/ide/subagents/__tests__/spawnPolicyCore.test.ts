/**
 * spawnPolicyCore 单测
 *
 * 覆盖：上限内放行、深度超限、并发超限回压、预算不足回压、禁用开关、
 * 部分放行数量计算、判定优先级与决策说明的关键数字。
 */
import {
  createSpawnPolicyCore,
  resolveSpawnDecision,
  resolveSubagentMaxConcurrency,
  type SpawnPolicyInput,
} from '../spawnPolicyCore';

/** 构造判定输入 */
function makeInput(overrides: Partial<SpawnPolicyInput> = {}): SpawnPolicyInput {
  return {
    depth: 0,
    maxDepth: 3,
    requested: 2,
    activeCount: 0,
    maxConcurrency: 4,
    ...overrides,
  };
}

describe('resolveSpawnDecision · 上限内放行', () => {
  it('深度与并发均在上限内时按请求数量放行', () => {
    const decision = resolveSpawnDecision(makeInput());
    expect(decision.allowed).toBe(true);
    expect(decision.granted).toBe(2);
    expect(decision.requested).toBe(2);
    expect(decision.reason).toBe('within-limit');
    expect(decision.backpressure).toBe(false);
  });

  it('请求数量为 0 时不派生任何子任务', () => {
    const decision = resolveSpawnDecision(makeInput({ requested: 0 }));
    expect(decision.allowed).toBe(false);
    expect(decision.granted).toBe(0);
    expect(decision.reason).toBe('within-limit');
  });
});

describe('resolveSpawnDecision · 深度上限', () => {
  it('达到最大深度时拒绝派生且不回压', () => {
    const decision = resolveSpawnDecision(makeInput({ depth: 3, maxDepth: 3 }));
    expect(decision.allowed).toBe(false);
    expect(decision.granted).toBe(0);
    expect(decision.reason).toBe('depth-exceeded');
    expect(decision.backpressure).toBe(false);
  });
});

describe('resolveSpawnDecision · 并发闸', () => {
  it('并发已满时回压而不是报错', () => {
    const decision = resolveSpawnDecision(makeInput({ activeCount: 4, maxConcurrency: 4 }));
    expect(decision.reason).toBe('concurrency-exceeded');
    expect(decision.backpressure).toBe(true);
    expect(decision.allowed).toBe(false);
    expect(decision.granted).toBe(0);
  });

  it('并发槽位不足时只放行可承载的数量', () => {
    const decision = resolveSpawnDecision(
      makeInput({ requested: 3, activeCount: 1, maxConcurrency: 2 }),
    );
    expect(decision.reason).toBe('concurrency-exceeded');
    expect(decision.granted).toBe(1);
    expect(decision.backpressure).toBe(true);
  });
});

describe('resolveSpawnDecision · 预算闸', () => {
  it('剩余预算不足时回压并给出 0 放行', () => {
    const decision = resolveSpawnDecision(
      makeInput({ requested: 2, remainingBudget: 100, perTaskBudget: 200 }),
    );
    expect(decision.reason).toBe('budget-exceeded');
    expect(decision.granted).toBe(0);
    expect(decision.backpressure).toBe(true);
  });

  it('预算只够部分子任务时按可承载数量放行', () => {
    const decision = resolveSpawnDecision(
      makeInput({ requested: 3, remainingBudget: 100, perTaskBudget: 40 }),
    );
    expect(decision.reason).toBe('budget-exceeded');
    expect(decision.granted).toBe(2);
    expect(decision.backpressure).toBe(true);
  });

  it('未提供预算时视为不限', () => {
    const decision = resolveSpawnDecision(makeInput({ requested: 5, maxConcurrency: 8 }));
    expect(decision.reason).toBe('within-limit');
    expect(decision.granted).toBe(5);
  });
});

describe('resolveSpawnDecision · 开关与优先级', () => {
  it('开关关闭时判定为禁用', () => {
    const decision = resolveSpawnDecision(makeInput({ enabled: false }));
    expect(decision.reason).toBe('disabled');
    expect(decision.allowed).toBe(false);
    expect(decision.granted).toBe(0);
    expect(decision.backpressure).toBe(false);
  });

  it('开关关闭优先于深度超限', () => {
    const decision = resolveSpawnDecision(makeInput({ enabled: false, depth: 9, maxDepth: 3 }));
    expect(decision.reason).toBe('disabled');
  });

  it('深度超限优先于并发超限', () => {
    const decision = resolveSpawnDecision(
      makeInput({ depth: 3, maxDepth: 3, activeCount: 9, maxConcurrency: 4 }),
    );
    expect(decision.reason).toBe('depth-exceeded');
  });

  it('并发超限优先于预算不足', () => {
    const decision = resolveSpawnDecision(
      makeInput({ activeCount: 4, maxConcurrency: 4, remainingBudget: 0, perTaskBudget: 100 }),
    );
    expect(decision.reason).toBe('concurrency-exceeded');
  });
});

describe('resolveSpawnDecision · 决策说明', () => {
  it('说明文本携带深度、并发与预算关键数字', () => {
    const decision = resolveSpawnDecision(
      makeInput({
        depth: 1,
        maxDepth: 3,
        requested: 2,
        activeCount: 2,
        maxConcurrency: 5,
        remainingBudget: 1000,
        perTaskBudget: 400,
      }),
    );
    expect(decision.explanation).toContain('1/3');
    expect(decision.explanation).toContain('2/5');
    expect(decision.explanation).toContain('1000');
    expect(decision.explanation).toContain('400');
  });

  it('预算不受限时说明文本标注不限', () => {
    const decision = resolveSpawnDecision(makeInput());
    expect(decision.explanation).toContain('不限');
  });
});

describe('createSpawnPolicyCore · 缺省上限', () => {
  it('未显式传入时使用核心缺省上限', () => {
    const core = createSpawnPolicyCore({ maxDepth: 1, maxConcurrency: 2 });
    expect(core.decide({ requested: 1, depth: 1 }).reason).toBe('depth-exceeded');
    expect(core.decide({ requested: 1, depth: 0, activeCount: 2 }).reason).toBe('concurrency-exceeded');
    expect(core.decide({ requested: 1, depth: 0 }).granted).toBe(1);
  });

  it('调用方可覆盖核心缺省上限', () => {
    const core = createSpawnPolicyCore({ maxDepth: 1 });
    expect(core.decide({ requested: 1, depth: 0, maxDepth: 5 }).reason).toBe('within-limit');
  });
});

describe('resolveSubagentMaxConcurrency', () => {
  it('默认 4 减预留 1 槽，有效并发为 3', () => {
    expect(resolveSubagentMaxConcurrency()).toBe(3);
    expect(resolveSubagentMaxConcurrency(undefined)).toBe(3);
  });

  it('显式配置生效并减预留槽；配置 1 时至少保留 1', () => {
    expect(resolveSubagentMaxConcurrency(8)).toBe(7);
    expect(resolveSubagentMaxConcurrency(1)).toBe(1);
  });

  it('非法配置回退默认档', () => {
    expect(resolveSubagentMaxConcurrency(Number.NaN)).toBe(3);
    expect(resolveSubagentMaxConcurrency(0)).toBe(3);
    expect(resolveSubagentMaxConcurrency(-2)).toBe(3);
  });
});
