/**
 * spawnPolicyCore 单测
 *
 * 覆盖：上限内放行、深度超限、并发超限回压、预算不足回压、禁用开关、
 * 部分放行数量计算、判定优先级与决策说明的关键数字。
 */
import {
  canSpawnAtDepth,
  collectSpawnLineage,
  createSpawnPolicyCore,
  resolveSpawnDecision,
  resolveSpawnDenial,
  resolveSubagentMaxConcurrency,
  spawnDenial,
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

describe('canSpawnAtDepth', () => {
  it('上限为 0 时任何深度都不可派生', () => {
    expect(canSpawnAtDepth(0, 0)).toBe(false);
  });

  it('单层上限下仅深度 0 可派生', () => {
    expect(canSpawnAtDepth(1, 0)).toBe(true);
    expect(canSpawnAtDepth(1, 1)).toBe(false);
  });

  it('负值上限表示不限深度', () => {
    expect(canSpawnAtDepth(-1, 0)).toBe(true);
    expect(canSpawnAtDepth(-1, 99)).toBe(true);
  });

  it('常规上限按当前深度严格比较', () => {
    expect(canSpawnAtDepth(3, 2)).toBe(true);
    expect(canSpawnAtDepth(3, 3)).toBe(false);
  });
});

describe('spawnDenial · 深度闸', () => {
  it('达到最大递归深度时拒绝并给出深度说明', () => {
    const denial = spawnDenial({
      agent: 'task',
      depth: 1,
      maxRecursionDepth: 1,
      spawns: '*',
    });
    expect(denial).toContain('深度');
    expect(denial).toContain('1');
  });

  it('深度上限内且允许名单放行时不拒绝', () => {
    expect(
      spawnDenial({ agent: 'scout', depth: 0, maxRecursionDepth: 1, spawns: '*' }),
    ).toBeUndefined();
  });

  it('负值深度上限不阻断', () => {
    expect(
      spawnDenial({ agent: 'scout', depth: 9, maxRecursionDepth: -1, spawns: '*' }),
    ).toBeUndefined();
  });
});

describe('spawnDenial · 自递归阻断', () => {
  it('同类型自我派生被阻断', () => {
    const denial = spawnDenial({
      agent: 'reviewer',
      parentAgent: 'reviewer',
      depth: 0,
      maxRecursionDepth: -1,
      spawns: '*',
    });
    expect(denial).toContain('递归');
    expect(denial).toContain('reviewer');
  });

  it('大小写与分隔符归一后仍识别为同类型', () => {
    expect(
      spawnDenial({
        agent: 'Security Reviewer',
        parentAgent: 'security-reviewer',
        depth: 0,
        maxRecursionDepth: -1,
        spawns: '*',
      }),
    ).toContain('递归');
  });

  it('不同类型不受自递归阻断', () => {
    expect(
      spawnDenial({
        agent: 'scout',
        parentAgent: 'reviewer',
        depth: 0,
        maxRecursionDepth: -1,
        spawns: '*',
      }),
    ).toBeUndefined();
  });
});

describe('spawnDenial · 允许名单', () => {
  it('不在允许名单内时拒绝并展示允许范围', () => {
    const denial = spawnDenial({
      agent: 'reviewer',
      depth: 0,
      maxRecursionDepth: -1,
      spawns: 'scout',
    });
    expect(denial).toContain('reviewer');
    expect(denial).toContain('scout');
  });

  it('spawns 为 false 时拒绝', () => {
    expect(
      spawnDenial({ agent: 'scout', depth: 0, maxRecursionDepth: -1, spawns: false }),
    ).toBeDefined();
  });

  it('允许名单命中时放行', () => {
    expect(
      spawnDenial({ agent: 'scout', depth: 0, maxRecursionDepth: -1, spawns: 'scout,reviewer' }),
    ).toBeUndefined();
  });
});

describe('collectSpawnLineage · 委托血缘链', () => {
  it('沿 spawnerAgentId 由近及远回溯父代理与祖先代理', () => {
    const root = { id: 'ta-1', subagentType: 'task' };
    const reviewer = { id: 'ta-2', subagentType: 'reviewer', spawnerAgentId: 'ta-1' };
    const scout = { id: 'ta-3', subagentType: 'scout', spawnerAgentId: 'ta-2' };
    const byId: Record<string, { id: string; subagentType: string; spawnerAgentId?: string }> = {
      [root.id]: root,
      [reviewer.id]: reviewer,
      [scout.id]: scout,
    };
    expect(collectSpawnLineage(scout, (id) => byId[id])).toEqual([
      { agentId: 'ta-3', agentType: 'scout' },
      { agentId: 'ta-2', agentType: 'reviewer' },
      { agentId: 'ta-1', agentType: 'task' },
    ]);
  });

  it('无父代理时返回空链', () => {
    expect(collectSpawnLineage(undefined, () => undefined)).toEqual([]);
  });

  it('血缘出现环路时提前终止且不重复', () => {
    const first = { id: 'ta-1', subagentType: 'task', spawnerAgentId: 'ta-2' };
    const second = { id: 'ta-2', subagentType: 'reviewer', spawnerAgentId: 'ta-1' };
    const byId: Record<string, { id: string; subagentType: string; spawnerAgentId?: string }> = {
      [first.id]: first,
      [second.id]: second,
    };
    expect(collectSpawnLineage(first, (id) => byId[id])).toEqual([
      { agentId: 'ta-1', agentType: 'task' },
      { agentId: 'ta-2', agentType: 'reviewer' },
    ]);
  });
});

describe('resolveSpawnDenial · 祖先链自递归防护', () => {
  it('正常链：父代理派生不同类型子代理放行', () => {
    const decision = resolveSpawnDenial({
      agent: 'scout',
      parentAgent: 'reviewer',
      ancestorLineage: [
        { agentId: 'ta-2', agentType: 'reviewer' },
        { agentId: 'ta-1', agentType: 'task' },
      ],
      depth: 0,
      maxRecursionDepth: -1,
      spawns: '*',
    });
    expect(decision.denied).toBe(false);
    expect(decision.reason).toBeUndefined();
    expect(decision.explanation).toBeUndefined();
  });

  it('祖先链命中同类型时拒绝并给出 self-recursion 原因', () => {
    const decision = resolveSpawnDenial({
      agent: 'reviewer',
      parentAgent: 'scout',
      ancestorLineage: [
        { agentId: 'ta-2', agentType: 'scout' },
        { agentId: 'ta-1', agentType: 'reviewer' },
      ],
      depth: 0,
      maxRecursionDepth: -1,
      spawns: '*',
    });
    expect(decision.denied).toBe(true);
    expect(decision.reason).toBe('self-recursion');
    expect(decision.explanation).toContain('self-recursion');
    expect(decision.explanation).toContain('reviewer');
    expect(decision.explanation).toContain('祖先链');
  });

  it('祖先链命名归一后同类型仍拒绝', () => {
    const decision = resolveSpawnDenial({
      agent: 'Security Reviewer',
      parentAgent: 'scout',
      ancestorLineage: [{ agentId: 'ta-1', agentType: 'security_reviewer' }],
      depth: 0,
      maxRecursionDepth: -1,
      spawns: '*',
    });
    expect(decision.reason).toBe('self-recursion');
  });

  it('请求同 agent id 时拒绝', () => {
    const decision = resolveSpawnDenial({
      agent: 'scout',
      agentId: 'ta-2',
      parentAgent: 'reviewer',
      ancestorLineage: [{ agentId: 'ta-2', agentType: 'reviewer' }],
      depth: 0,
      maxRecursionDepth: -1,
      spawns: '*',
    });
    expect(decision.denied).toBe(true);
    expect(decision.reason).toBe('self-recursion');
  });

  it('父代理同类型仍按 self-recursion 拒绝', () => {
    const decision = resolveSpawnDenial({
      agent: 'reviewer',
      parentAgent: 'reviewer',
      depth: 0,
      maxRecursionDepth: -1,
      spawns: '*',
    });
    expect(decision.reason).toBe('self-recursion');
    expect(decision.explanation).toContain('self-recursion');
  });

  it('深度超限优先给出 depth-exceeded 原因', () => {
    const decision = resolveSpawnDenial({
      agent: 'reviewer',
      parentAgent: 'reviewer',
      depth: 1,
      maxRecursionDepth: 1,
      spawns: '*',
    });
    expect(decision.reason).toBe('depth-exceeded');
    expect(decision.explanation).toContain('深度');
  });

  it('允许名单拒绝归因 allowlist-denied', () => {
    const decision = resolveSpawnDenial({
      agent: 'reviewer',
      depth: 0,
      maxRecursionDepth: -1,
      spawns: 'scout',
    });
    expect(decision.reason).toBe('allowlist-denied');
  });
});

describe('resolveSpawnDecision · 预算与并发回归', () => {
  it('预算不足仍回压且不改变既有原因', () => {
    const decision = resolveSpawnDecision(
      makeInput({ requested: 1, remainingBudget: 50, perTaskBudget: 100 }),
    );
    expect(decision.reason).toBe('budget-exceeded');
    expect(decision.backpressure).toBe(true);
  });

  it('并发满仍回压且不改变既有原因', () => {
    const decision = resolveSpawnDecision(
      makeInput({ requested: 1, activeCount: 3, maxConcurrency: 3 }),
    );
    expect(decision.reason).toBe('concurrency-exceeded');
    expect(decision.backpressure).toBe(true);
  });
});
