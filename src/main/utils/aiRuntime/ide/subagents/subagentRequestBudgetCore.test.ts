// info subagentRequestBudgetCore 单测：预算解析 / 阶梯阶段 / prepareStep 注入 / 硬停判定
import {
  buildSubagentRequestBudgetNotice,
  buildSubagentRequestBudgetPrepareStep,
  buildSubagentRequestWrapUpInstruction,
  createSubagentRequestBudgetState,
  evaluateSubagentRequestBudget,
  resolveSubagentRequestBudget,
  shouldHardStopSubagentRequestBudget,
} from './subagentRequestBudgetCore';

describe('resolveSubagentRequestBudget', () => {
  it('普通子代理默认 60 次，1.5 倍强制收尾，宽限 5 次', () => {
    expect(resolveSubagentRequestBudget()).toEqual({
      softBudget: 60,
      forceWrapUpAt: 90,
      hardStopAt: 95,
    });
  });

  it('只读/聚焦子代理使用更低预算 30 次', () => {
    expect(resolveSubagentRequestBudget({ focused: true })).toEqual({
      softBudget: 30,
      forceWrapUpAt: 45,
      hardStopAt: 50,
    });
  });

  it('显式配置优先；0 或负数关闭守卫', () => {
    expect(resolveSubagentRequestBudget({ configured: 20 })).toEqual({
      softBudget: 20,
      forceWrapUpAt: 30,
      hardStopAt: 35,
    });
    expect(resolveSubagentRequestBudget({ configured: 0 })).toBeNull();
    expect(resolveSubagentRequestBudget({ configured: -1 })).toBeNull();
  });
});

describe('evaluateSubagentRequestBudget', () => {
  it('按软预算 / 强制收尾线 / 硬停线分阶段', () => {
    const budget = resolveSubagentRequestBudget({ configured: 10 })!;
    const state = createSubagentRequestBudgetState();
    expect(evaluateSubagentRequestBudget(9, budget, state)).toBe('normal');
    expect(evaluateSubagentRequestBudget(10, budget, state)).toBe('notice');
    // info 提醒发出后不再重复通知，但仍继续累计
    state.noticeSent = true;
    expect(evaluateSubagentRequestBudget(10, budget, state)).toBe('normal');
    expect(evaluateSubagentRequestBudget(15, budget, state)).toBe('force-wrap-up');
    expect(evaluateSubagentRequestBudget(20, budget, state)).toBe('hard-stop');
  });

  it('预算关闭时恒为 normal', () => {
    expect(
      evaluateSubagentRequestBudget(999, null, createSubagentRequestBudgetState()),
    ).toBe('normal');
  });
});

describe('shouldHardStopSubagentRequestBudget', () => {
  it('到达硬停线才返回 true', () => {
    const budget = resolveSubagentRequestBudget({ configured: 10 })!;
    expect(shouldHardStopSubagentRequestBudget(19, budget)).toBe(false);
    expect(shouldHardStopSubagentRequestBudget(20, budget)).toBe(true);
    expect(shouldHardStopSubagentRequestBudget(999, null)).toBe(false);
  });
});

describe('预算文案', () => {
  it('软提醒携带已用请求数与强制收尾线', () => {
    const budget = resolveSubagentRequestBudget({ configured: 10 })!;
    const text = buildSubagentRequestBudgetNotice(10, budget);
    expect(text).toContain('10');
    expect(text).toContain('15');
    expect(text).toContain('收尾');
  });

  it('强制收尾文案要求 partial 并禁用工具', () => {
    const budget = resolveSubagentRequestBudget({ configured: 10 })!;
    const text = buildSubagentRequestWrapUpInstruction(15, budget);
    expect(text).toContain('[status: partial]');
    expect(text).toContain('工具已禁用');
  });
});

describe('buildSubagentRequestBudgetPrepareStep', () => {
  it('预算关闭返回 undefined（不装配）', () => {
    expect(
      buildSubagentRequestBudgetPrepareStep({
        budget: null,
        state: createSubagentRequestBudgetState(),
      }),
    ).toBeUndefined();
  });

  it('到软预算追加一次收尾提醒，原消息数组不变', () => {
    const budget = resolveSubagentRequestBudget({ configured: 3 })!;
    const state = createSubagentRequestBudgetState();
    const prepare = buildSubagentRequestBudgetPrepareStep({ budget, state })!;
    const original = [{ role: 'user' as const, content: 'task' }];
    const result = prepare({ messages: original, steps: [{}, {}, {}] });
    expect(result?.messages).toHaveLength(2);
    expect(original).toHaveLength(1);
    expect(result?.activeTools).toBeUndefined();
    expect(state.noticeSent).toBe(true);
    // info 第二次调用不重复注入
    expect(prepare({ messages: original, steps: [{}, {}, {}] })).toBeUndefined();
  });

  it('到强制收尾线禁用工具并要求 partial', () => {
    const budget = resolveSubagentRequestBudget({ configured: 2 })!;
    const state = createSubagentRequestBudgetState();
    const prepare = buildSubagentRequestBudgetPrepareStep({ budget, state })!;
    const result = prepare({
      messages: [{ role: 'user', content: 'task' }],
      steps: [{}, {}, {}],
    });
    expect(result?.activeTools).toEqual([]);
    expect(result?.toolChoice).toBe('none');
    expect(state.wrapUpSent).toBe(true);
    const last = result?.messages?.[1] as { content: string } | undefined;
    expect(last?.content).toContain('[status: partial]');
  });

  it('到硬停线继续禁用工具（由 stopWhen 终止）', () => {
    const budget = resolveSubagentRequestBudget({ configured: 2 })!;
    const state = createSubagentRequestBudgetState();
    const prepare = buildSubagentRequestBudgetPrepareStep({ budget, state })!;
    const result = prepare({
      messages: [{ role: 'user', content: 'task' }],
      steps: [{}, {}, {}, {}, {}, {}, {}, {}],
    });
    expect(result?.activeTools).toEqual([]);
    expect(result?.toolChoice).toBe('none');
    expect(state.hardStopSent).toBe(true);
  });

  it('跨轮累计：priorSteps 计入请求数', () => {
    const budget = resolveSubagentRequestBudget({ configured: 3 })!;
    const state = createSubagentRequestBudgetState();
    const prepare = buildSubagentRequestBudgetPrepareStep({
      budget,
      state,
      priorSteps: () => 3,
    })!;
    const result = prepare({ messages: [{ role: 'user', content: 'task' }], steps: [] });
    expect(result?.messages).toHaveLength(2);
    expect(state.noticeSent).toBe(true);
  });
});
