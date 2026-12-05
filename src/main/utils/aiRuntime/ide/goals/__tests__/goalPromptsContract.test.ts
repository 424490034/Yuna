/**
 * goalPrompts 契约测试 — 锁定 goal 提示词正文的强制语义与脱敏边界
 * 覆盖：active 规则 / continuation 续跑 / budget-limit 收口 / 上下文包裹
 */

import { renderGoalPrompt } from '../goalPrompts';
import {
  buildGoalInjectionSection,
  buildGoalModeContextBlock,
} from '../goalInjection';
import { Goal, GoalModeState } from '../goalModeCore';

/** 提示词正文不得出现的品牌标识 */
const FORBIDDEN_BRANDS = [
  'OMP',
  'oh-my-pi',
  'Oh My Pi',
  'cherry',
  'clawx',
  'omp://',
  '~/.omp',
];

/** 提示词正文不得出现的来源追溯措辞 */
const FORBIDDEN_PROVENANCE = [
  '对齐',
  '参照',
  '同步自',
  '移植自',
  '照搬',
  '摘自',
  '对标',
  '基准',
  '原版',
  '参考实现',
];

/** 构造 goal 基线（可局部覆写） */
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

/** 构造模式态基线 */
function makeState(status: Goal['status']): GoalModeState {
  return {
    enabled: true,
    mode: 'active',
    goal: makeGoal({ status }),
  };
}

/** 断言正文无品牌标识、无来源措辞、无残留占位符 */
function expectCleanText(text: string): void {
  for (const brand of FORBIDDEN_BRANDS) {
    expect(text).not.toContain(brand);
  }
  for (const word of FORBIDDEN_PROVENANCE) {
    expect(text).not.toContain(word);
  }
  expect(text).not.toContain('{{');
  expect(text).not.toContain('}}');
}

describe('renderGoalPrompt 契约', () => {
  it('active：聚焦目标、保持完整、完成前审计、预算耗尽不算完成', () => {
    const out = renderGoalPrompt('active', makeGoal());
    expect(out).toContain('Goal mode active');
    expect(out).toContain('MUST keep full objective intact');
    expect(out).toContain('NEVER redefine success');
    expect(out).toContain('audit current repo state');
    expect(out).toContain('Budget exhaustion ≠ completion');
    expect(out).toContain('leave goal active');
    expectCleanText(out);
  });

  it('continuation：续跑到完成、六步审计、执行而非叙述', () => {
    const out = renderGoalPrompt('continuation', makeGoal());
    expect(out).toContain('Continue active goal.');
    expect(out).toContain('Autonomous continuation');
    expect(out).toContain('1. Objective → concrete deliverables');
    expect(out).toContain('6. Budget exhaustion ≠ completion');
    expect(out).toContain('Unfinished: keep working');
    expect(out).toContain('NEVER narrate continuation — execute');
    expectCleanText(out);
  });

  it('budget-limit：停止新增实质工作、收口、未证完成不得 complete', () => {
    const out = renderGoalPrompt('budget-limit', makeGoal());
    expect(out).toContain('Active goal token budget reached.');
    expect(out).toContain('NEVER start new substantive work');
    expect(out).toContain('Wrap up this turn soon');
    expect(out).toContain('Budget exhaustion ≠ completion');
    expect(out).toContain('NEVER call `goal({op:"complete"})` unless');
    expectCleanText(out);
  });

  it('变量插值：objective 与预算/剩余/用时均落位', () => {
    const out = renderGoalPrompt(
      'active',
      makeGoal({
        objective: '修复登录 <bug>',
        tokenBudget: 5000,
        tokensUsed: 1200,
        timeUsedSeconds: 42,
      }),
    );
    expect(out).toContain('修复登录 &lt;bug&gt;');
    expect(out).toContain('Tokens used: 1200');
    expect(out).toContain('Token budget: 5000');
    expect(out).toContain('Tokens remaining: 3800');
    expect(out).toContain('Time used: 42 seconds');
    expectCleanText(out);
  });
});

describe('buildGoalModeContextBlock 契约', () => {
  it('active：goal-mode-context 包裹并承载 active 规则', () => {
    const block = buildGoalModeContextBlock(makeState('active'));
    expect(block.startsWith('<goal-mode-context>')).toBe(true);
    expect(block.endsWith('</goal-mode-context>')).toBe(true);
    expect(block).toContain('<goal_context>');
    expect(block).toContain('MUST keep full objective intact');
    expectCleanText(block);
  });

  it('budget-limited：包裹并承载预算收口指引', () => {
    const block = buildGoalModeContextBlock(makeState('budget-limited'));
    expect(block).toContain('<goal-mode-context>');
    expect(block).toContain('Active goal token budget reached.');
    expect(block).toContain('NEVER start new substantive work');
    expectCleanText(block);
  });

  it('未启用或非记账态：不注入', () => {
    expect(buildGoalModeContextBlock(undefined)).toBe('');
    expect(
      buildGoalModeContextBlock({ ...makeState('active'), enabled: false }),
    ).toBe('');
    expect(buildGoalModeContextBlock(makeState('complete'))).toBe('');
  });
});

describe('buildGoalInjectionSection 契约', () => {
  it('continuation 轮追加 goal-continuation 包裹', () => {
    const section = buildGoalInjectionSection(makeState('active'), true);
    expect(section).toContain('<goal-mode-context>');
    expect(section).toContain('<goal-continuation>');
    expect(section).toContain('Continue active goal.');
    expectCleanText(section);
  });
});
