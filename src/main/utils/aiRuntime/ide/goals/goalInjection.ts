/**
 * goalInjection — 主对话轮 goal 注入段构建（末条 user 消息尾部追加）
 * 三段包裹：goal-mode-context（active/budget-limit 状态面）+ goal-continuation（续跑指令）
 * 续跑轮额外注入 todo_context（当前目标的实时待办进度）
 * 注入位置：追加 last user 消息尾部，保持前缀缓存稳定
 */

import { GoalModeState } from './goalModeCore';
import { renderGoalPrompt } from './goalPrompts';
import type { TodoItem } from '../chat/todoCore';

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
 * goal 作用域待办上下文块（续跑轮注入）：
 * 把持久化 todo 当作当前目标的实时进度状态，提示模型开工前对照，
 * 避免续跑轮（无可见用户催促）在陈旧 in_progress 上继续推进。
 * @param todos 当前线程待办列表
 */
export function buildGoalTodoContextBlock(todos: readonly TodoItem[]): string {
  if (todos.length === 0) {
    return '';
  }
  const done = todos.filter((item) => item.status === 'completed').length;
  const open = todos.length - done;
  const lines = todos.map((item) => `- [${item.status}] ${item.content}`);
  return [
    '<todo_context>',
    '持久化待办是当前目标的实时进度状态，不是旧对话装饰；续跑轮没有可见的用户催促，请把它当作实时状态。',
    '开始实质工作前，先对照下一步动作与待办；若条目已过期、已完成或不再是当前指针，先调用 TodoWrite 标记完成或重写列表，不要留着陈旧的 in_progress 去推进后续阶段。',
    `总体：${done}/${todos.length} 完成，${open} 未完成。`,
    ...lines,
    '</todo_context>',
  ].join('\n');
}

/**
 * 轮注入段（runIdeChatTurn 消息组装消费）：
 * active 轮 = goal-mode-context 段；continuation 轮追加 goal-continuation 段与 todo_context 段
 * @param state 线程模式态
 * @param isContinuation 是否续跑轮
 * @param todos 当前线程待办列表（续跑轮注入 todo_context；缺省不注入）
 */
export function buildGoalInjectionSection(
  state: GoalModeState | undefined,
  isContinuation: boolean,
  todos?: readonly TodoItem[],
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
    // info 续跑轮注入 goal 作用域待办上下文（无待办时为空串）
    const todoBlock = todos && todos.length > 0 ? buildGoalTodoContextBlock(todos) : '';
    if (todoBlock) {
      sections.push(todoBlock);
    }
  }
  return sections.join('\n\n');
}
