/**
 * mcpSessionToolViewState — 会话级工具视图的内存状态与调用窗口辅助
 *
 * 维护会话 LRU、调用记录、工具归属与租约清理；目录与授予逻辑由核心层驱动。
 */

import {
  DEFAULT_MCP_VIEW_CALL_LEASE_MS,
  DEFAULT_MCP_VIEW_CHANGE_LIMIT,
  DEFAULT_MCP_VIEW_SESSION_LIMIT,
  type McpSessionToolViewOptions,
  type McpToolViewChangeRecord,
  type McpToolViewChangeSource,
} from './mcpSessionToolViewTypes';

/** 单次调用的隔离记录 */
export interface McpCallRecord {
  /** 调用自增标识 */
  readonly id: number;
  /** 发起调用的会话键 */
  readonly sessionId: string;
  /** 调用开始时的工具名快照 */
  readonly baseline: Set<string>;
  /** 调用开始时间 */
  readonly startedAt: number;
}

/** 视图运行态 */
export interface McpViewState {
  /** 服务器 → 当前工具集合 */
  readonly catalog: Map<string, Set<string>>;
  /** 服务器 → 工具名 → 可见该工具的会话集合（空集合表示待归属） */
  readonly scoped: Map<string, Map<string, Set<string>>>;
  /** 已开启的会话键（迭代顺序即最近使用顺序） */
  readonly sessions: Map<string, true>;
  /** 服务器 → 进行中的调用记录 */
  readonly calls: Map<string, McpCallRecord[]>;
  /** 服务器 → 工具名 → 归属调用标识 */
  readonly owners: Map<string, Map<string, number>>;
  /** 已删除服务器标记，阻止迟到的调用结束复活 */
  readonly removedServers: Set<string>;
  /** 变更记录 */
  readonly records: McpToolViewChangeRecord[];
  /** 时钟 */
  readonly now: () => number;
  /** 变更记录上限 */
  readonly maxRecords: number;
  /** 会话视图上限 */
  readonly maxSessions: number;
  /** 调用租约时长 */
  readonly callLeaseMs: number;
  /** 下一个调用标识 */
  nextCallId: number;
}

/** 追加变更记录的参数 */
interface ChangeRecordInput {
  /** 会话键 */
  readonly sessionId: string;
  /** 变更来源 */
  readonly source: McpToolViewChangeSource;
  /** 服务器名 */
  readonly serverName: string;
  /** 新增工具 */
  readonly added: readonly string[];
  /** 移除工具 */
  readonly removed: readonly string[];
}

/** 创建视图运行态 */
export function createViewState(options: McpSessionToolViewOptions = {}): McpViewState {
  return {
    catalog: new Map(),
    scoped: new Map(),
    sessions: new Map(),
    calls: new Map(),
    owners: new Map(),
    removedServers: new Set(),
    records: [],
    now: options.now ?? Date.now,
    maxRecords: Math.max(1, options.maxChangeRecords ?? DEFAULT_MCP_VIEW_CHANGE_LIMIT),
    maxSessions: Math.max(1, options.maxSessions ?? DEFAULT_MCP_VIEW_SESSION_LIMIT),
    callLeaseMs: Math.max(1, options.callLeaseMs ?? DEFAULT_MCP_VIEW_CALL_LEASE_MS),
    nextCallId: 1,
  };
}

/** 追加一条变更记录并按上限截断 */
export function recordChange(
  state: McpViewState,
  input: ChangeRecordInput,
): McpToolViewChangeRecord {
  const entry: McpToolViewChangeRecord = { ...input, at: state.now() };
  state.records.push(entry);
  if (state.records.length > state.maxRecords) {
    state.records.splice(0, state.records.length - state.maxRecords);
  }
  return entry;
}

/** 将会话移动到最近使用位置 */
export function touchSession(state: McpViewState, sessionId: string): void {
  if (!state.sessions.has(sessionId)) return;
  state.sessions.delete(sessionId);
  state.sessions.set(sessionId, true);
}

/** 读取指定服务器的工具作用域表（按需创建） */
export function ensureScoped(
  state: McpViewState,
  serverName: string,
): Map<string, Set<string>> {
  const existing = state.scoped.get(serverName);
  if (existing) return existing;
  const created = new Map<string, Set<string>>();
  state.scoped.set(serverName, created);
  return created;
}

/** 读取指定服务器的工具归属表（按需创建） */
export function ensureOwners(
  state: McpViewState,
  serverName: string,
): Map<string, number> {
  const existing = state.owners.get(serverName);
  if (existing) return existing;
  const created = new Map<string, number>();
  state.owners.set(serverName, created);
  return created;
}

/** 清理空归属表 */
export function pruneOwners(state: McpViewState, serverName: string): void {
  const owners = state.owners.get(serverName);
  if (owners && owners.size === 0) state.owners.delete(serverName);
}

/** 选取最早开始且基线不含该工具的调用 */
export function pickOwner(
  calls: readonly McpCallRecord[],
  toolName: string,
): McpCallRecord | undefined {
  let best: McpCallRecord | undefined;
  for (const call of calls) {
    if (call.baseline.has(toolName)) continue;
    if (
      !best ||
      call.startedAt < best.startedAt ||
      (call.startedAt === best.startedAt && call.id < best.id)
    ) {
      best = call;
    }
  }
  return best;
}

/** 读取服务器进行中的调用 */
export function activeCalls(state: McpViewState, serverName: string): McpCallRecord[] {
  return state.calls.get(serverName) ?? [];
}

/** 取出并移除会话在该服务器最早开始的调用记录 */
export function takeCall(
  state: McpViewState,
  serverName: string,
  sessionId: string,
): McpCallRecord | undefined {
  const list = state.calls.get(serverName);
  if (!list) return undefined;
  const index = list.findIndex((call) => call.sessionId === sessionId);
  if (index < 0) return undefined;
  const [call] = list.splice(index, 1);
  if (list.length === 0) state.calls.delete(serverName);
  return call;
}

/** 处理失效归属：转交最早在飞调用，无在飞且无会话持有时释放为全局 */
export function releaseOwners(
  state: McpViewState,
  serverName: string,
  deadCallIds: ReadonlySet<number>,
  remainingCalls: readonly McpCallRecord[],
  promoted: string[],
): void {
  const table = state.scoped.get(serverName);
  if (!table) return;
  const owners = state.owners.get(serverName);
  for (const [toolName, sessionIds] of [...table]) {
    const owner = owners?.get(toolName);
    if (owner === undefined || !deadCallIds.has(owner)) continue;
    const nextOwner = pickOwner(remainingCalls, toolName);
    if (nextOwner) {
      owners?.set(toolName, nextOwner.id);
      continue;
    }
    owners?.delete(toolName);
    if (sessionIds.size === 0) {
      table.delete(toolName);
      promoted.push(toolName);
    }
  }
  if (table.size === 0) state.scoped.delete(serverName);
  pruneOwners(state, serverName);
}

/** 释放会话视图：移除授予、调用记录与失效归属 */
export function closeSessionState(state: McpViewState, sessionId: string): void {
  state.sessions.delete(sessionId);
  const deadCallIds = new Set<number>();
  for (const [serverName, list] of [...state.calls]) {
    const removed = list.filter((call) => call.sessionId === sessionId);
    if (removed.length === 0) continue;
    for (const call of removed) deadCallIds.add(call.id);
    const remaining = list.filter((call) => call.sessionId !== sessionId);
    if (remaining.length > 0) state.calls.set(serverName, remaining);
    else state.calls.delete(serverName);
  }
  for (const [serverName, table] of [...state.scoped]) {
    for (const [_toolName, sessionIds] of [...table]) sessionIds.delete(sessionId);
    const remaining = state.calls.get(serverName) ?? [];
    const promoted: string[] = [];
    releaseOwners(state, serverName, deadCallIds, remaining, promoted);
    if (table.size === 0) state.scoped.delete(serverName);
  }
}

/** 淘汰最久未使用的会话直到满足容量上限 */
function pruneSessions(state: McpViewState): void {
  while (state.sessions.size > state.maxSessions) {
    const oldest = state.sessions.keys().next().value;
    if (oldest === undefined) return;
    closeSessionState(state, oldest);
  }
}

/** 开启会话；返回是否为首次开启 */
export function openSessionState(state: McpViewState, sessionId: string): boolean {
  if (state.sessions.has(sessionId)) {
    touchSession(state, sessionId);
    return false;
  }
  state.sessions.set(sessionId, true);
  pruneSessions(state);
  return true;
}
