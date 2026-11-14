/**
 * mcpSessionToolViewLease — 调用租约兜底
 *
 * 调用超时未返回时清理在飞记录，并按归属把未授予的工具释放给其他调用或全局。
 */

import {
  recordChange,
  releaseOwners,
  type McpViewState,
} from './mcpSessionToolViewState';
import { GLOBAL_MCP_VIEW_SESSION } from './mcpSessionToolViewTypes';

/** 超时清理在飞调用并释放其未授予的工具 */
export function sweepExpiredCalls(state: McpViewState): void {
  const time = state.now();
  for (const [serverName, list] of [...state.calls]) {
    const expired = list.filter((call) => time - call.startedAt >= state.callLeaseMs);
    if (expired.length === 0) continue;
    const deadCallIds = new Set(expired.map((call) => call.id));
    const remaining = list.filter((call) => !deadCallIds.has(call.id));
    if (remaining.length > 0) state.calls.set(serverName, remaining);
    else state.calls.delete(serverName);
    const promoted: string[] = [];
    releaseOwners(state, serverName, deadCallIds, remaining, promoted);
    recordChange(state, {
      sessionId: GLOBAL_MCP_VIEW_SESSION,
      source: 'call-timeout',
      serverName,
      added: promoted.sort((left, right) => left.localeCompare(right)),
      removed: [],
    });
  }
}
