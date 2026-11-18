/**
 * goalInjection 注入段测试（PAR-47 user 尾部注入 + 三段包裹）
 */

import {
  buildGoalInjectionSection,
  buildGoalModeContextBlock,
  GOAL_CONTEXT_OPEN,
} from '../goalInjection';
import { GoalModeState } from '../goalModeCore';
import { appendTurnContextToLastUser } from '../../chat/turnContextCore';

/** 构造状态基线 */
function makeState(status: GoalModeState['goal']['status']): GoalModeState {
  return {
    enabled: true,
    mode: 'active',
    goal: {
      id: 'g1',
      objective: '验证登录功能',
      status,
      tokenBudget: 10000,
      tokensUsed: 500,
      timeUsedSeconds: 10,
      createdAt: 1,
      updatedAt: 2,
    },
  };
}

describe('buildGoalModeContextBlock', () => {
  it('active 态渲染 goal-mode-context 包裹 active 模板', () => {
    const block = buildGoalModeContextBlock(makeState('active'));
    expect(block.startsWith('<goal-mode-context>')).toBe(true);
    expect(block.endsWith('</goal-mode-context>')).toBe(true);
    expect(block).toContain(GOAL_CONTEXT_OPEN);
    expect(block).toContain('验证登录功能');
  });

  it('budget-limited 态渲染 budget-limit 段', () => {
    const block = buildGoalModeContextBlock(makeState('budget-limited'));
    expect(block).toContain('goal-mode-context');
    expect(block).toContain('Active goal token budget reached.');
  });

  it('非记账态返回空串', () => {
    expect(buildGoalModeContextBlock(makeState('paused'))).toBe('');
    expect(buildGoalModeContextBlock(makeState('complete'))).toBe('');
    expect(buildGoalModeContextBlock(undefined)).toBe('');
  });
});

describe('buildGoalInjectionSection', () => {
  it('active 态 → goal-mode-context 段', () => {
    const section = buildGoalInjectionSection(makeState('active'), false);
    expect(section).toContain('<goal-mode-context>');
  });

  it('continuation 轮 → 追加 continuation 段（goal-continuation 包裹）', () => {
    const section = buildGoalInjectionSection(makeState('active'), true);
    expect(section).toContain('<goal-mode-context>');
    expect(section).toContain('<goal-continuation>');
    expect(section).toContain('Continue active goal.');
  });

  it('非 active → 空串（不注入）', () => {
    expect(buildGoalInjectionSection(makeState('paused'), true)).toBe('');
    expect(buildGoalInjectionSection(makeState('complete'), true)).toBe('');
    expect(buildGoalInjectionSection(makeState('dropped'), true)).toBe('');
  });

  it('注入只追加末条 user 尾部：system 前缀逐字节不变、原历史不被改写', () => {
    const system = 'SYSTEM PREFIX: stable instructions';
    const history = [
      { role: 'system', content: system },
      { role: 'user', content: '第一条用户消息' },
      { role: 'assistant', content: '第一条回复' },
      { role: 'user', content: '第二条用户消息' },
    ];
    const section = buildGoalInjectionSection(makeState('active'), false);
    const injected = appendTurnContextToLastUser(history, section);

    expect(injected[0]).toEqual(history[0]);
    expect(injected[0].content).toBe(system);
    expect(injected[1]).toEqual(history[1]);
    expect(injected[2]).toEqual(history[2]);
    expect(injected[3].content.startsWith('第二条用户消息')).toBe(true);
    expect(injected[3].content.endsWith(section)).toBe(true);
    // info 单次注入仅追加一个 goal-mode-context 段
    expect(injected[3].content.split('<goal-mode-context>')).toHaveLength(2);
    // info 纯函数不改写原始历史
    expect(history[3].content).toBe('第二条用户消息');
  });
});
