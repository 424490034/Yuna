/**
 * goalBudgetProgress 纯计算核心测试（正常/接近/超限/无预算/缺数据/多维度）
 */

import {
  GOAL_BUDGET_APPROACH_RATIO,
  computeGoalBudgetDimension,
  computeGoalBudgetProgress,
  formatGoalBudgetProgress,
  goalBudgetInputFromGoal,
} from '../goalBudgetProgress';
import type { Goal } from '../goalModeCore';

/** 构造 goal 基线（可覆盖字段） */
function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'g1',
    objective: 'x',
    status: 'active',
    tokensUsed: 0,
    timeUsedSeconds: 0,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

describe('computeGoalBudgetDimension 单维度', () => {
  it('正常进度：已用/上限/剩余/百分比', () => {
    const out = computeGoalBudgetDimension('token', { budget: 1000, used: 500 });
    expect(out.state).toBe('ok');
    expect(out.budget).toBe(1000);
    expect(out.used).toBe(500);
    expect(out.remaining).toBe(500);
    expect(out.percent).toBe(50);
  });

  it('接近阈值：达到 80% 即 approaching', () => {
    expect(GOAL_BUDGET_APPROACH_RATIO).toBe(0.8);
    const atRatio = computeGoalBudgetDimension('token', {
      budget: 1000,
      used: 800,
    });
    expect(atRatio.state).toBe('approaching');
    expect(atRatio.percent).toBe(80);
    const below = computeGoalBudgetDimension('token', {
      budget: 1000,
      used: 799,
    });
    expect(below.state).toBe('ok');
  });

  it('超限：达到或超过上限即 exceeded，剩余钳零、百分比可超 100', () => {
    const exact = computeGoalBudgetDimension('cost', { budget: 10, used: 10 });
    expect(exact.state).toBe('exceeded');
    expect(exact.remaining).toBe(0);
    const over = computeGoalBudgetDimension('cost', { budget: 10, used: 12 });
    expect(over.state).toBe('exceeded');
    expect(over.percent).toBe(120);
  });

  it('无预算：off，不把已知用量误当有界', () => {
    const out = computeGoalBudgetDimension('time', { used: 30 });
    expect(out.state).toBe('off');
    expect(out.budget).toBeNull();
    expect(out.used).toBeNull();
    expect(out.remaining).toBeNull();
    expect(out.percent).toBeNull();
  });

  it('无效预算（0/负数/NaN）按无预算处理', () => {
    for (const budget of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(computeGoalBudgetDimension('token', { budget, used: 5 }).state).toBe(
        'off',
      );
    }
  });

  it('缺数据：有预算但用量缺失或非法 → unknown', () => {
    expect(computeGoalBudgetDimension('token', { budget: 1000 }).state).toBe(
      'unknown',
    );
    expect(
      computeGoalBudgetDimension('token', { budget: 1000, used: -1 }).state,
    ).toBe('unknown');
    const out = computeGoalBudgetDimension('token', {
      budget: 1000,
      used: Number.NaN,
    });
    expect(out.state).toBe('unknown');
    expect(out.percent).toBeNull();
  });
});

describe('computeGoalBudgetProgress 汇总', () => {
  it('三维度正常 → ok', () => {
    const out = computeGoalBudgetProgress({
      token: { budget: 1000, used: 100 },
      cost: { budget: 10, used: 2 },
      time: { budget: 100, used: 10 },
    });
    expect(out.state).toBe('ok');
    expect(out.reason).toBeUndefined();
  });

  it('任一接近 → approaching', () => {
    const out = computeGoalBudgetProgress({
      token: { budget: 1000, used: 100 },
      time: { budget: 100, used: 90 },
    });
    expect(out.state).toBe('approaching');
    expect(out.reason).toBeUndefined();
  });

  it('任一超限 → exceeded 并按 token/cost/time 顺序取首个原因', () => {
    const out = computeGoalBudgetProgress({
      token: { budget: 100, used: 150 },
      cost: { budget: 10, used: 20 },
    });
    expect(out.state).toBe('exceeded');
    expect(out.reason).toEqual({
      code: 'goal-budget-exceeded',
      kind: 'token',
      used: 150,
      budget: 100,
      percent: 150,
    });
  });

  it('token 正常但 cost 超限 → 原因落在 cost', () => {
    const out = computeGoalBudgetProgress({
      token: { budget: 1000, used: 100 },
      cost: { budget: 10, used: 15 },
    });
    expect(out.state).toBe('exceeded');
    expect(out.reason?.kind).toBe('cost');
  });

  it('有预算缺用量 → unknown（不被无预算维度掩盖）', () => {
    const out = computeGoalBudgetProgress({
      token: { budget: 1000, used: 100 },
      cost: { budget: 10 },
    });
    expect(out.state).toBe('unknown');
    expect(out.dimensions.cost.state).toBe('unknown');
  });

  it('全部无预算 → off', () => {
    const out = computeGoalBudgetProgress({});
    expect(out.state).toBe('off');
    expect(out.dimensions.token.state).toBe('off');
    expect(out.dimensions.cost.state).toBe('off');
    expect(out.dimensions.time.state).toBe('off');
  });
});

describe('goalBudgetInputFromGoal 真实字段映射', () => {
  it('仅 token 有真实预算；时间/成本无预算字段保持 off，不虚构上限', () => {
    const input = goalBudgetInputFromGoal(
      makeGoal({
        tokenBudget: 500,
        tokensUsed: 100,
        timeUsedSeconds: 30,
      }),
    );
    const out = computeGoalBudgetProgress(input);
    expect(out.state).toBe('ok');
    expect(out.dimensions.token.percent).toBe(20);
    expect(out.dimensions.time.state).toBe('off');
    expect(out.dimensions.cost.state).toBe('off');
  });

  it('无预算 goal → 汇总 off', () => {
    const out = computeGoalBudgetProgress(
      goalBudgetInputFromGoal(makeGoal({ tokensUsed: 100 })),
    );
    expect(out.state).toBe('off');
  });

  it('超预算 goal → 汇总 exceeded 且 reason 指向 token', () => {
    const out = computeGoalBudgetProgress(
      goalBudgetInputFromGoal(makeGoal({ tokenBudget: 100, tokensUsed: 120 })),
    );
    expect(out.state).toBe('exceeded');
    expect(out.reason?.kind).toBe('token');
  });
});

describe('formatGoalBudgetProgress 展示文本', () => {
  it('无预算输出 off', () => {
    expect(formatGoalBudgetProgress(computeGoalBudgetProgress({}))).toBe('off');
  });

  it('正常维度输出百分比与已用/上限', () => {
    const text = formatGoalBudgetProgress(
      computeGoalBudgetProgress({ token: { budget: 1000, used: 500 } }),
    );
    expect(text).toBe('token: 50% (ok, 500/1000)');
  });

  it('缺数据维度输出 unknown', () => {
    const text = formatGoalBudgetProgress(
      computeGoalBudgetProgress({ token: { budget: 1000 } }),
    );
    expect(text).toBe('token: unknown (budget 1000)');
  });
});
