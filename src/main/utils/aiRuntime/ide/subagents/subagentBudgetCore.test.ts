// info subagentBudgetCore 单测：软预算解析 / 注入判定 / 文案构造 / prepareStep 装配 / 跨轮预算账本
import {
  buildSubagentBudgetNotice,
  buildSubagentBudgetPrepareStep,
  buildSubagentFinalStepInstruction,
  createSubagentCrossRoundBudget,
  resolveSubagentStepBudget,
  shouldForceSubagentFinalStep,
  shouldInjectSubagentBudgetNotice,
} from './subagentBudgetCore';

describe('resolveSubagentStepBudget', () => {
  it('常规上限：通知起点为 80% 且严格小于硬上限', () => {
    expect(resolveSubagentStepBudget(50)).toEqual({ noticeFromStep: 40, hardStopAt: 50 });
    expect(resolveSubagentStepBudget(10)).toEqual({ noticeFromStep: 8, hardStopAt: 10 });
    expect(resolveSubagentStepBudget(3)).toEqual({ noticeFromStep: 2, hardStopAt: 3 });
  });

  it('不限制（Infinity）与非正数：禁用返回 null', () => {
    expect(resolveSubagentStepBudget(Number.POSITIVE_INFINITY)).toBeNull();
    expect(resolveSubagentStepBudget(0)).toBeNull();
    expect(resolveSubagentStepBudget(-5)).toBeNull();
  });

  it('过短上限（1 步）无收尾空间：禁用', () => {
    expect(resolveSubagentStepBudget(1)).toBeNull();
  });

  it('通知起点顶到硬上限时禁用（至少留 1 步收尾）', () => {
    // 2 步：floor(2*0.8)=1，1 < 2 成立，应启用
    expect(resolveSubagentStepBudget(2)).toEqual({ noticeFromStep: 1, hardStopAt: 2 });
  });
});

describe('shouldInjectSubagentBudgetNotice', () => {
  const budget = resolveSubagentStepBudget(10)!;

  it('未达通知起点：不注入', () => {
    expect(shouldInjectSubagentBudgetNotice(0, budget)).toBe(false);
    expect(shouldInjectSubagentBudgetNotice(7, budget)).toBe(false);
  });

  it('达到起点且未到硬上限：注入', () => {
    expect(shouldInjectSubagentBudgetNotice(8, budget)).toBe(true);
    expect(shouldInjectSubagentBudgetNotice(9, budget)).toBe(true);
  });

  it('达到硬上限：不再注入（stopWhen 已终止）', () => {
    expect(shouldInjectSubagentBudgetNotice(10, budget)).toBe(false);
  });

  it('预算禁用（null）：恒不注入', () => {
    expect(shouldInjectSubagentBudgetNotice(99, null)).toBe(false);
  });
});

describe('buildSubagentBudgetNotice', () => {
  it('文案携带已用步数与上限', () => {
    const budget = resolveSubagentStepBudget(50)!;
    const text = buildSubagentBudgetNotice(40, budget);
    expect(text).toContain('40');
    expect(text).toContain('50');
    expect(text).toContain('收尾');
  });
});

describe('shouldForceSubagentFinalStep', () => {
  const budget = resolveSubagentStepBudget(10)!;

  it('最后一步（hardStopAt-1）起强制收尾', () => {
    expect(shouldForceSubagentFinalStep(8, budget)).toBe(false);
    expect(shouldForceSubagentFinalStep(9, budget)).toBe(true);
    expect(shouldForceSubagentFinalStep(10, budget)).toBe(true);
  });

  it('预算禁用时恒不强制', () => {
    expect(shouldForceSubagentFinalStep(99, null)).toBe(false);
  });
});

describe('buildSubagentFinalStepInstruction', () => {
  it('文案要求 partial 并说明工具已禁用', () => {
    const budget = resolveSubagentStepBudget(10)!;
    const text = buildSubagentFinalStepInstruction(9, budget);
    expect(text).toContain('工具已禁用');
    expect(text).toContain('[status: partial]');
    expect(text).toContain('9');
  });
});

describe('buildSubagentBudgetPrepareStep', () => {
  it('预算禁用返回 undefined（不装配 prepareStep）', () => {
    expect(buildSubagentBudgetPrepareStep(Number.POSITIVE_INFINITY)).toBeUndefined();
  });

  it('未达起点返回 undefined（消息原样发送）', () => {
    const prepare = buildSubagentBudgetPrepareStep(10)!;
    expect(prepare({ messages: [{ role: 'user', content: 'a' }], steps: [{}] })).toBeUndefined();
  });

  it('达到起点：copy-on-write 追加收尾通知，原数组不变', () => {
    const prepare = buildSubagentBudgetPrepareStep(10)!;
    const original = [{ role: 'user' as const, content: 'a' }];
    const result = prepare({ messages: original, steps: [{}, {}, {}, {}, {}, {}, {}, {}] });
    expect(result).toBeDefined();
    expect(result!.messages).toHaveLength(2);
    expect(original).toHaveLength(1);
    const notice = result!.messages![1] as { role: string; content: string };
    expect(notice.role).toBe('user');
    expect(notice.content).toContain('收尾');
  });

  it('最后一步：禁用工具并追加强制收尾指令', () => {
    const prepare = buildSubagentBudgetPrepareStep(10)!;
    const result = prepare({
      messages: [{ role: 'user' as const, content: 'a' }],
      steps: [{}, {}, {}, {}, {}, {}, {}, {}, {}],
    });
    expect(result).toBeDefined();
    expect(result!.activeTools).toEqual([]);
    expect(result!.toolChoice).toBe('none');
    const last = result!.messages?.[1] as { content: string } | undefined;
    expect(last?.content).toContain('[status: partial]');
  });

  it('steps 缺失时按 0 步处理（不注入，fail-safe）', () => {
    const prepare = buildSubagentBudgetPrepareStep(10)!;
    expect(prepare({ messages: [] })).toBeUndefined();
  });

  it('跨轮累计：上一轮已消耗步数计入通知判定（yield 恢复后预算延续）', () => {
    const prepare = buildSubagentBudgetPrepareStep(10, { priorSteps: () => 8 })!;
    // info 本轮 0 步，但累计 8 步已达通知起点（floor(10*0.8)=8）
    const result = prepare({ messages: [{ role: 'user', content: 'a' }], steps: [] });
    expect(result).toBeDefined();
    const notice = result!.messages![1] as { role: string; content: string };
    expect(notice.content).toContain('8');
  });

  it('跨轮累计未达起点时不注入（行为与单轮一致）', () => {
    const prepare = buildSubagentBudgetPrepareStep(10, { priorSteps: () => 3 })!;
    expect(prepare({ messages: [{ role: 'user', content: 'a' }], steps: [] })).toBeUndefined();
  });

  it('未传 priorSteps 时行为不变（既有单轮语义兼容）', () => {
    const prepare = buildSubagentBudgetPrepareStep(10)!;
    expect(prepare({ messages: [{ role: 'user', content: 'a' }], steps: [] })).toBeUndefined();
  });
});

describe('createSubagentCrossRoundBudget', () => {
  it('跨轮累计消耗步数', () => {
    const budget = createSubagentCrossRoundBudget(3);
    budget.recordRound(4);
    budget.recordRound(6);
    expect(budget.consumedSteps()).toBe(10);
  });

  it('纯等待轮不计步：yield 待决期间的记录被忽略', () => {
    const budget = createSubagentCrossRoundBudget(3);
    budget.recordRound(4);
    // info yield 待决：等待调用方取回产出期间暂停计数
    budget.beginYieldPending();
    budget.recordRound(6);
    expect(budget.consumedSteps()).toBe(4);
    // info 恢复后继续累计
    budget.endYieldPending();
    budget.recordRound(2);
    expect(budget.consumedSteps()).toBe(6);
  });

  it('tryResumeAfterYield 在硬上限内许可并占用名额', () => {
    const budget = createSubagentCrossRoundBudget(2);
    expect(budget.tryResumeAfterYield()).toBe(true);
    expect(budget.tryResumeAfterYield()).toBe(true);
    // info 达硬上限后拒绝（防无限 yield 循环）
    expect(budget.tryResumeAfterYield()).toBe(false);
  });

  it('快照导出只读状态（消耗步数/待决标记/恢复轮数）', () => {
    const budget = createSubagentCrossRoundBudget(1);
    budget.recordRound(3);
    budget.beginYieldPending();
    expect(budget.snapshot()).toEqual({
      consumedSteps: 3,
      yieldPending: true,
      yieldResumedRounds: 0,
    });
    budget.endYieldPending();
    budget.tryResumeAfterYield();
    expect(budget.snapshot()).toEqual({
      consumedSteps: 3,
      yieldPending: false,
      yieldResumedRounds: 1,
    });
  });
});
