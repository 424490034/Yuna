/**
 * goalTransitions 测试：合法迁移放行、非法迁移与终态出边拒绝
 */

import {
  assertGoalTransition,
  canTransitionGoal,
} from '../goalTransitions';
import type { GoalStatus } from '../goalModeCore';

describe('canTransitionGoal 合法迁移', () => {
  it('active 可暂停、完成、中止、进入预算受限', () => {
    expect(canTransitionGoal('active', 'paused')).toBe(true);
    expect(canTransitionGoal('active', 'complete')).toBe(true);
    expect(canTransitionGoal('active', 'dropped')).toBe(true);
    expect(canTransitionGoal('active', 'budget-limited')).toBe(true);
  });

  it('paused 可恢复、完成、中止', () => {
    expect(canTransitionGoal('paused', 'active')).toBe(true);
    expect(canTransitionGoal('paused', 'complete')).toBe(true);
    expect(canTransitionGoal('paused', 'dropped')).toBe(true);
  });

  it('budget-limited 可停、完成、中止', () => {
    expect(canTransitionGoal('budget-limited', 'paused')).toBe(true);
    expect(canTransitionGoal('budget-limited', 'complete')).toBe(true);
    expect(canTransitionGoal('budget-limited', 'dropped')).toBe(true);
  });
});

describe('canTransitionGoal 非法迁移', () => {
  it('complete 无出边', () => {
    const targets: GoalStatus[] = ['active', 'paused', 'dropped', 'budget-limited'];
    for (const target of targets) {
      expect(canTransitionGoal('complete', target)).toBe(false);
    }
  });

  it('dropped 无出边', () => {
    const targets: GoalStatus[] = ['active', 'paused', 'complete', 'budget-limited'];
    for (const target of targets) {
      expect(canTransitionGoal('dropped', target)).toBe(false);
    }
  });

  it('同态自迁移拒绝', () => {
    expect(canTransitionGoal('active', 'active')).toBe(false);
    expect(canTransitionGoal('paused', 'paused')).toBe(false);
  });
});

describe('assertGoalTransition', () => {
  it('合法迁移不抛错', () => {
    expect(() => assertGoalTransition('paused', 'active')).not.toThrow();
  });

  it('非法迁移抛出可定位错误', () => {
    expect(() => assertGoalTransition('complete', 'active')).toThrow(
      /illegal goal transition: complete -> active/,
    );
  });
});
