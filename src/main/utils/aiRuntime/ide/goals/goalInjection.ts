/**
 * goalInjection — 主对话轮 goal 注入段构建（PAR-47 user 尾部注入）
 * 三段包裹：goal-mode-context（active/budget-limit 状态面）+ goal-continuation（续跑指令）
 * 注入位置差异（已确认）：追加 last user 消息尾部，保 deepseek 前缀缓存
 */

import { GoalModeState } from './goalModeCore';
import { renderGoalPrompt } from './goalPrompts';

/** goal-mode-context 包裹开标 */
export const GOAL_CONTEXT_OPEN = '<goal_context>';

/**
 * goal-mode-context 包裹块（active → active 模板；budget-limited → budget-limit 模板；
 * 其余状态 → 空串不注入）
 * @param state 线程模式态
 */
export function buildGoalModeContextBlock(
  state: GoalModeState | undefined,
): string {
  if (!state || !state.enabled) {
    return '';
  }
  if (state.goal.status === 'active') {
    return `<goal-mode-context>\n${renderGoalPrompt('active', state.goal)}\n</goal-mode-context>`;
  }
  if (state.goal.status === 'budget-limited') {
    return `<goal-mode-context>\n${renderGoalPrompt('budget-limit', state.goal)}\n</goal-mode-context>`;
  }
  return '';
}

/**
 * 轮注入段（runIdeChatTurn 消息组装消费）：
 * active 轮 = goal-mode-context 段；continuation 轮追加 goal-continuation 段
 * @param state 线程模式态
 * @param isContinuation 是否续跑轮
 */
export function buildGoalInjectionSection(
  state: GoalModeState | undefined,
  isContinuation: boolean,
): string {
  const sections: string[] = [];
  const contextBlock = buildGoalModeContextBlock(state);
  if (contextBlock) {
    sections.push(contextBlock);
  }
  // info continuation 段仅在 active 态追加（budget-limited 已由 contextBlock 换为收口指引）
  if (isContinuation && state?.enabled && state.goal.status === 'active') {
    sections.push(
      `<goal-continuation>\n${renderGoalPrompt('continuation', state.goal)}\n</goal-continuation>`,
    );
  }
  return sections.join('\n\n');
}
