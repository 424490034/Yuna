// info mainTurnBudgetCore 单测：两档软预算解析 / 分档文案 / prepareStep 装配
import {
  buildMainTurnBudgetNotice,
  resolveMainTurnStepBudget,
} from '../mainTurnBudgetCore';

describe('resolveMainTurnStepBudget', () => {
  it('常规上限：一级 80% / 二级 95%，均严格小于硬上限', () => {
    expect(resolveMainTurnStepBudget(50)).toEqual({
      noticeFromStep: 40,
      finalNoticeFromStep: 47,
      hardStopAt: 50,
    });
    expect(resolveMainTurnStepBudget(100)).toEqual({
      noticeFromStep: 80,
      finalNoticeFromStep: 95,
      hardStopAt: 100,
    });
  });

  it('不限制（Infinity）与非正数：禁用返回 null', () => {
    expect(resolveMainTurnStepBudget(Number.POSITIVE_INFINITY)).toBeNull();
    expect(resolveMainTurnStepBudget(0)).toBeNull();
    expect(resolveMainTurnStepBudget(-5)).toBeNull();
  });

  it('过短上限（1 步）无收尾空间：禁用', () => {
    expect(resolveMainTurnStepBudget(1)).toBeNull();
  });

  it('小上限：一级起点顶到硬上限时禁用（至少留 1 步收尾）', () => {
    // 2 步：floor(2*0.8)=1 < 2，启用；二级 floor(2*0.95)=1
    expect(resolveMainTurnStepBudget(2)).toEqual({
      noticeFromStep: 1,
      finalNoticeFromStep: 1,
      hardStopAt: 2,
    });
  });
});

describe('buildMainTurnBudgetNotice', () => {
  const budget = resolveMainTurnStepBudget(100)!;

  it('未达一级起点：不注入', () => {
    expect(buildMainTurnBudgetNotice(0, budget)).toBeUndefined();
    expect(buildMainTurnBudgetNotice(79, budget)).toBeUndefined();
  });

  it('达一级起点未到二级：常规收尾提醒', () => {
    const text = buildMainTurnBudgetNotice(80, budget);
    expect(text).toBeDefined();
    expect(text).toContain('80');
    expect(text).toContain('100');
    expect(text).toContain('收敛');
  });

  it('达二级起点：强制收尾（立即输出最终结论）', () => {
    const text = buildMainTurnBudgetNotice(95, budget);
    expect(text).toBeDefined();
    expect(text).toContain('立即');
    expect(text).toContain('最终结论');
  });

  it('达到硬上限：不再注入（stopWhen 已终止）', () => {
    expect(buildMainTurnBudgetNotice(100, budget)).toBeUndefined();
  });

  it('预算禁用（null）：恒不注入', () => {
    expect(buildMainTurnBudgetNotice(99, null)).toBeUndefined();
  });
});
