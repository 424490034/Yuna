/**
 * toolConversationStateCore — 工具会话状态回收收口
 *
 * 工具会话状态分散在已读登记、原生读缓存、重读环路 tracker、编辑快照分桶与
 * 冲突登记表中，统一在此按作用域或线程回收：
 * - advisor 每次审阅结束回收本次作用域，避免审阅次数累积；
 * - 线程删除时回收该线程下全部作用域（含子代理）。
 */

import { clearToolConversationScopeState, clearThreadToolConversationState } from './ideReadFileCache';
import { disposeConflictHistory, disposeConflictHistoryScope } from './ideConflictHistoryCore';
import { disposeReadLoopTrackerScope, disposeReadLoopTrackerThread } from './readLoopGuardCore';
import { disposeEditStoresForScope, disposeEditStoresForThread } from './tools/editIntegration';

/** 单作用域回收入参 */
export interface DisposeToolConversationScopeParams {
  /** 作用域键（主轮=线程键；子代理/advisor=线程+代理标识） */
  scopeKey: string;
}

/**
 * 回收单个工具会话作用域的全部状态
 * @param params 作用域键
 */
export function disposeToolConversationScope(params: DisposeToolConversationScopeParams): void {
  const { scopeKey } = params;
  clearToolConversationScopeState(scopeKey);
  disposeReadLoopTrackerScope(scopeKey);
  disposeEditStoresForScope(scopeKey);
  disposeConflictHistoryScope(scopeKey);
}

/**
 * 回收线程下全部工具会话作用域的状态（线程删除联动）
 * @param threadId 线程 id
 */
export function disposeToolConversationThread(threadId: string): void {
  clearThreadToolConversationState(threadId);
  disposeReadLoopTrackerThread(threadId);
  disposeEditStoresForThread(threadId);
  disposeConflictHistory(threadId);
}
