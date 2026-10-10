// info subagentBudgetCore 单测：软预算解析 / 注入判定 / 文案构造 / prepareStep 装配
import {
  buildSubagentBudgetNotice,
  buildSubagentBudgetPrepareStep,
  resolveSubagentStepBudget,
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
    const notice = result!.messages[1] as { role: string; content: string };
    expect(notice.role).toBe('user');
    expect(notice.content).toContain('收尾');
  });

  it('steps 缺失时按 0 步处理（不注入，fail-safe）', () => {
    const prepare = buildSubagentBudgetPrepareStep(10)!;
    expect(prepare({ messages: [] })).toBeUndefined();
  });
});
