/**
 * goalPrompts 模板渲染测试（结构段/变量插值/字面量/转义）
 */

import { renderGoalPrompt } from '../goalPrompts';
import { Goal } from '../goalModeCore';

/** 构造测试 goal 基线 */
function makeGoal(overrides?: Partial<Goal>): Goal {
  return {
    id: 'goal-1',
    objective: '验证登录功能',
    status: 'active',
    tokenBudget: 5000,
    tokensUsed: 1200,
    timeUsedSeconds: 30,
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

describe('renderGoalPrompt', () => {
  it('active 模板：结构段与五变量齐全', () => {
    const out = renderGoalPrompt('active', makeGoal());
    expect(out).toContain('<goal_context>');
    expect(out).toContain('</goal_context>');
    expect(out).toContain('<objective>');
    expect(out).toContain('验证登录功能');
    expect(out).toContain('Tokens used: 1200');
    expect(out).toContain('Token budget: 5000');
    expect(out).toContain('Tokens remaining: 3800');
    expect(out).toContain('Time used: 30 seconds');
    expect(out).toContain('NEVER redefine success');
    expect(out).toContain('Budget exhaustion ≠ completion');
  });

  it('continuation 模板：六步审计清单与 complete 判据', () => {
    const out = renderGoalPrompt('continuation', makeGoal());
    expect(out).toContain('Continue active goal.');
    expect(out).toContain('MUST audit current repo state');
    expect(out).toContain('1. Objective → concrete deliverables');
    expect(out).toContain('6. Budget exhaustion ≠ completion');
    expect(out).toContain('NEVER narrate continuation — execute');
  });

  it('budget-limit 模板：软收口指引与禁 complete 句', () => {
    const out = renderGoalPrompt('budget-limit', makeGoal());
    expect(out).toContain('Active goal token budget reached.');
    expect(out).toContain('NEVER start new substantive work');
    expect(out).toContain('NEVER call');
  });

  it('无预算字面量：tokenBudget=none / remaining=unbounded', () => {
    const out = renderGoalPrompt('active', makeGoal({ tokenBudget: undefined }));
    expect(out).toContain('Token budget: none');
    expect(out).toContain('Tokens remaining: unbounded');
  });

  it('objective XML 转义（<script> 不破坏模板结构）', () => {
    const out = renderGoalPrompt('active', makeGoal({ objective: '<script>' }));
    expect(out).toContain('&lt;script&gt;');
    expect(out).not.toContain('<script>');
  });
});
