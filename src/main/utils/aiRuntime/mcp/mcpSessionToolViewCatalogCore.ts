/**
 * mcpSessionToolViewCatalogCore — 服务器目录与调用结束的视图变更
 *
 * 目录增删、调用窗口内工具归属与结束授予均在运行态上完成，变更由调用方读取。
 */

import {
  activeCalls,
  assignEntryId,
  deleteEntryId,
  deleteServerEntryIds,
  ensureOwners,
  ensureScoped,
  pickOwner,
  pruneOwners,
  recordChange,
  takeCall,
  type McpViewState,
} from './mcpSessionToolViewState';
import {
  GLOBAL_MCP_VIEW_SESSION,
  type McpServerToolCatalogEntry,
  type McpToolCallEndInput,
  type McpToolViewChangeRecord,
} from './mcpSessionToolViewTypes';

/** 按工具名稳定排序 */
function sortNames(names: readonly string[]): string[] {
  return [...names].sort((left, right) => left.localeCompare(right));
}

/** 会话首次开启时继承派生来源已授予的工具 */
export function seedSession(
  state: McpViewState,
  sessionId: string,
  seedSessionId?: string,
): void {
  if (!seedSessionId) return;
  for (const [serverName, tools] of state.scoped) {
    const granted: string[] = [];
    for (const [toolName, sessionIds] of tools) {
      if (!sessionIds.has(seedSessionId)) continue;
      sessionIds.add(sessionId);
      granted.push(toolName);
    }
    if (granted.length > 0) {
      recordChange(state, {
        sessionId,
        source: 'session-open',
        serverName,
        added: sortNames(granted),
        removed: [],
      });
    }
  }
}

/** 服务器整体移除：清理目录、调用与作用域并记录来源 */
export function removeServer(
  state: McpViewState,
  serverName: string,
  changes: McpToolViewChangeRecord[],
): void {
  const removed = [...(state.catalog.get(serverName) ?? [])];
  state.catalog.delete(serverName);
  state.scoped.delete(serverName);
  state.calls.delete(serverName);
  state.owners.delete(serverName);
  deleteServerEntryIds(state, serverName);
  // 标记删除，阻止迟到的调用结束把服务器写回目录
  state.removedServers.add(serverName);
  changes.push(
    recordChange(state, {
      sessionId: GLOBAL_MCP_VIEW_SESSION,
      source: 'server-removed',
      serverName,
      added: [],
      removed,
    }),
  );
}

/** 服务器整体新增：全部会话可见并记录来源 */
export function addServer(
  state: McpViewState,
  entry: McpServerToolCatalogEntry,
  changes: McpToolViewChangeRecord[],
): void {
  state.catalog.set(entry.serverName, new Set(entry.toolNames));
  state.removedServers.delete(entry.serverName);
  changes.push(
    recordChange(state, {
      sessionId: GLOBAL_MCP_VIEW_SESSION,
      source: 'server-added',
      serverName: entry.serverName,
      added: [...entry.toolNames],
      removed: [],
    }),
  );
}

/** 已有服务器的工具增减：调用窗口内增量挂作用域，窗口外增量全局可见 */
export function updateServer(
  state: McpViewState,
  entry: McpServerToolCatalogEntry,
  changes: McpToolViewChangeRecord[],
): void {
  const serverName = entry.serverName;
  const previous = state.catalog.get(serverName) ?? new Set<string>();
  const nextTools = new Set(entry.toolNames);
  const added = [...nextTools].filter((name) => !previous.has(name));
  const removed = [...previous].filter((name) => !nextTools.has(name));
  const calls = activeCalls(state, serverName);
  const table = ensureScoped(state, serverName);
  const owners = ensureOwners(state, serverName);
  const globalAdds: string[] = [];
  for (const toolName of added) {
    if (table.has(toolName)) continue;
    if (calls.length === 0) {
      globalAdds.push(toolName);
      continue;
    }
    // 窗口内新增只归属最早开始的调用，避免重叠窗口互相可见
    table.set(toolName, new Set());
    assignEntryId(state, serverName, toolName);
    owners.set(toolName, (pickOwner(calls, toolName) ?? calls[0]).id);
  }
  for (const toolName of removed) {
    table.delete(toolName);
    owners.delete(toolName);
    deleteEntryId(state, serverName, toolName);
  }
  if (table.size === 0) state.scoped.delete(serverName);
  pruneOwners(state, serverName);
  state.catalog.set(serverName, nextTools);
  if (globalAdds.length > 0 || removed.length > 0) {
    changes.push(
      recordChange(state, {
        sessionId: GLOBAL_MCP_VIEW_SESSION,
        source: 'server-announce',
        serverName,
        added: sortNames(globalAdds),
        removed,
      }),
    );
  }
}

/** 调用结束：按本次调用基线授予工具并同步目录 */
export function finishCall(
  state: McpViewState,
  input: McpToolCallEndInput,
): McpToolViewChangeRecord | null {
  const serverName = input.serverName;
  const call = takeCall(state, serverName, input.sessionId);
  // 调用期间服务器被删除：丢弃调用状态，避免复活服务器
  if (state.removedServers.has(serverName)) return null;
  const nextTools = new Set(input.toolNames);
  const previous = state.catalog.get(serverName) ?? new Set<string>();
  if (!call) {
    state.catalog.set(serverName, nextTools);
    return null;
  }
  const table = ensureScoped(state, serverName);
  const owners = ensureOwners(state, serverName);
  const calls = [...activeCalls(state, serverName), call];
  // 本调用期间出现且未全局可见的工具进入作用域，并按最早调用归属
  for (const toolName of nextTools) {
    if (call.baseline.has(toolName)) continue;
    if (table.has(toolName)) {
      if (!owners.has(toolName)) {
        owners.set(toolName, (pickOwner(calls, toolName) ?? call).id);
      }
      continue;
    }
    if (previous.has(toolName)) continue;
    table.set(toolName, new Set());
    assignEntryId(state, serverName, toolName);
    owners.set(toolName, (pickOwner(calls, toolName) ?? call).id);
  }
  const granted: string[] = [];
  const canGrant = state.sessions.has(input.sessionId);
  for (const [toolName, sessionIds] of [...table]) {
    if (!nextTools.has(toolName)) {
      table.delete(toolName);
      owners.delete(toolName);
      deleteEntryId(state, serverName, toolName);
      continue;
    }
    if (!canGrant) continue;
    // 调用前已存在的工具允许后续调用继承；窗口内新增只授予归属调用
    if (!call.baseline.has(toolName) && owners.get(toolName) !== call.id) continue;
    if (sessionIds.has(input.sessionId)) continue;
    sessionIds.add(input.sessionId);
    granted.push(toolName);
  }
  const removed = [...previous].filter((toolName) => !nextTools.has(toolName));
  if (table.size === 0) state.scoped.delete(serverName);
  pruneOwners(state, serverName);
  state.catalog.set(serverName, nextTools);
  if (granted.length === 0 && removed.length === 0) return null;
  return recordChange(state, {
    sessionId: input.sessionId,
    source: 'session-call',
    serverName,
    added: sortNames(granted),
    removed,
  });
}
