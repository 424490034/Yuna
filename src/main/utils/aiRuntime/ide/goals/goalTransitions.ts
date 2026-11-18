/**
 * goalTransitions — goal 生命周期状态机迁移表与断言
 * 只描述状态可达关系，不碰 IO；完成（complete）与中止（dropped）为终态，无出边
 */

import type { GoalStatus } from './goalModeCore';

/** 合法目标状态迁移表（from → 可到达目标态） */
const ALLOWED_TRANSITIONS: Readonly<Record<GoalStatus, readonly GoalStatus[]>> = {
  active: ['budget-limited', 'paused', 'complete', 'dropped'],
  'budget-limited': ['active', 'paused', 'complete', 'dropped'],
  paused: ['active', 'complete', 'dropped'],
  complete: [],
  dropped: [],
};

/**
 * 判断目标状态迁移是否合法
 * @param from 当前状态
 * @param to 目标状态
 */
export function canTransitionGoal(from: GoalStatus, to: GoalStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * 断言目标状态迁移合法，非法时抛出可定位错误
 * @param from 当前状态
 * @param to 目标状态
 */
export function assertGoalTransition(from: GoalStatus, to: GoalStatus): void {
  if (!canTransitionGoal(from, to)) {
    throw new Error(`illegal goal transition: ${from} -> ${to}`);
  }
}
