/**
 * mcpSessionToolViewCore — MCP 会话级工具视图纯核心
 *
 * 视图状态全部驻留内存，不触碰工具定义缓存与提示词参数；
 * 调用方在每轮装配工具前同步服务器目录，再按会话键读取可见工具。
 */

import {
  DEFAULT_MCP_VIEW_CHANGE_LIMIT,
  GLOBAL_MCP_VIEW_SESSION,
  type McpOpenSessionInput,
  type McpServerToolCatalogEntry,
  type McpSessionToolViewOptions,
  type McpSessionToolViewStore,
  type McpToolCallBeginInput,
  type McpToolCallEndInput,
  type McpToolViewChangeRecord,
  type McpToolViewChangeSource,
  type McpVisibleToolRef,
} from './mcpSessionToolViewTypes';

/** 记录一条变更的参数 */
interface ChangeRecordInput {
  readonly sessionId: string;
  readonly source: McpToolViewChangeSource;
  readonly serverName: string;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/**
 * 创建会话级工具视图存储
 *
 * @param options 时钟与容量选项
 * @returns 视图存储实例
 */
export function createMcpSessionToolViewStore(
  options: McpSessionToolViewOptions = {},
): McpSessionToolViewStore {
  /** 最近一次同步的服务器工具目录 */
  const catalog = new Map<string, Set<string>>();
  /** 服务器 → 工具名 → 可见该工具的会话集合（缺省表示全局可见） */
  const scoped = new Map<string, Map<string, Set<string>>>();
  /** 已开启的会话视图键 */
  const sessions = new Set<string>();
  /** 服务器 → 进行中的调用数 */
  const inFlight = new Map<string, number>();
  /** 服务器 → 窗口首调用开始时的工具名快照 */
  const callBaseline = new Map<string, Set<string>>();
  /** 变更记录（FIFO 截断） */
  const records: McpToolViewChangeRecord[] = [];
  const now = options.now ?? Date.now;
  const maxRecords = Math.max(1, options.maxChangeRecords ?? DEFAULT_MCP_VIEW_CHANGE_LIMIT);

  /** 追加一条变更记录 */
  const record = (input: ChangeRecordInput): McpToolViewChangeRecord => {
    const entry: McpToolViewChangeRecord = { ...input, at: now() };
    records.push(entry);
    if (records.length > maxRecords) records.splice(0, records.length - maxRecords);
    return entry;
  };

  /** 读取指定服务器的工具作用域表（按需创建） */
  const ensureScoped = (serverName: string): Map<string, Set<string>> => {
    const existing = scoped.get(serverName);
    if (existing) return existing;
    const created = new Map<string, Set<string>>();
    scoped.set(serverName, created);
    return created;
  };

  /** 把某服务器的全部作用域工具授予会话 */
  const grantServerTools = (serverName: string, sessionId: string): string[] => {
    const tools = scoped.get(serverName);
    if (!tools) return [];
    const granted: string[] = [];
    for (const [toolName, sessionIds] of tools) {
      if (sessionIds.has(sessionId)) continue;
      sessionIds.add(sessionId);
      granted.push(toolName);
    }
    return granted;
  };

  /** 会话首次开启时继承派生来源已授予的工具 */
  const seedSession = (sessionId: string, seedSessionId?: string): void => {
    if (!seedSessionId) return;
    for (const [serverName, tools] of scoped) {
      const granted: string[] = [];
      for (const [toolName, sessionIds] of tools) {
        if (!sessionIds.has(seedSessionId)) continue;
        sessionIds.add(sessionId);
        granted.push(toolName);
      }
      if (granted.length > 0) {
        record({ sessionId, source: 'session-open', serverName, added: granted, removed: [] });
      }
    }
  };

  /** 服务器整体移除：清理目录与作用域并记录来源 */
  const removeServer = (serverName: string, changes: McpToolViewChangeRecord[]): void => {
    const removed = [...(catalog.get(serverName) ?? [])];
    catalog.delete(serverName);
    scoped.delete(serverName);
    callBaseline.delete(serverName);
    inFlight.delete(serverName);
    changes.push(
      record({ sessionId: GLOBAL_MCP_VIEW_SESSION, source: 'server-removed', serverName, added: [], removed }),
    );
  };

  /** 服务器整体新增：全部会话可见并记录来源 */
  const addServer = (entry: McpServerToolCatalogEntry, changes: McpToolViewChangeRecord[]): void => {
    catalog.set(entry.serverName, new Set(entry.toolNames));
    changes.push(
      record({
        sessionId: GLOBAL_MCP_VIEW_SESSION,
        source: 'server-added',
        serverName: entry.serverName,
        added: [...entry.toolNames],
        removed: [],
      }),
    );
  };

  /** 已有服务器的工具增减：调用窗口内增量先挂作用域，窗口外增量全局可见 */
  const updateServer = (entry: McpServerToolCatalogEntry, changes: McpToolViewChangeRecord[]): void => {
    const previous = catalog.get(entry.serverName) ?? new Set<string>();
    const nextTools = new Set(entry.toolNames);
    const added = [...nextTools].filter((name) => !previous.has(name));
    const removed = [...previous].filter((name) => !nextTools.has(name));
    const callWindowActive = (inFlight.get(entry.serverName) ?? 0) > 0;
    const table = ensureScoped(entry.serverName);
    const globalAdds: string[] = [];
    for (const toolName of added) {
      if (table.has(toolName)) continue;
      if (callWindowActive) table.set(toolName, new Set());
      else globalAdds.push(toolName);
    }
    for (const toolName of removed) table.delete(toolName);
    if (table.size === 0) scoped.delete(entry.serverName);
    catalog.set(entry.serverName, nextTools);
    if (globalAdds.length > 0 || removed.length > 0) {
      changes.push(
        record({
          sessionId: GLOBAL_MCP_VIEW_SESSION,
          source: 'server-announce',
          serverName: entry.serverName,
          added: globalAdds,
          removed,
        }),
      );
    }
  };

  /** 调用结束：授予窗口内增量并同步目录 */
  const finishCall = (input: McpToolCallEndInput): McpToolViewChangeRecord | null => {
    const current = inFlight.get(input.serverName) ?? 0;
    const remaining = current > 0 ? current - 1 : 0;
    if (remaining > 0) inFlight.set(input.serverName, remaining);
    else inFlight.delete(input.serverName);

    const baseline = callBaseline.get(input.serverName);
    const nextTools = new Set(input.toolNames);
    const added = baseline ? [...nextTools].filter((name) => !baseline.has(name)) : [];
    const removed = baseline ? [...baseline].filter((name) => !nextTools.has(name)) : [];
    const table = added.length > 0 ? ensureScoped(input.serverName) : scoped.get(input.serverName);
    if (table) {
      for (const toolName of added) {
        if (!table.has(toolName)) table.set(toolName, new Set());
      }
      // 目录里已不存在的工具同步从作用域清理，避免陈旧条目
      for (const toolName of [...table.keys()]) {
        if (!nextTools.has(toolName)) table.delete(toolName);
      }
      if (table.size === 0) scoped.delete(input.serverName);
    }
    // 调用返回后可见该服务器当前所有作用域工具（窗口内增量在此授予）
    const granted = grantServerTools(input.serverName, input.sessionId);
    catalog.set(input.serverName, nextTools);
    if (remaining === 0) callBaseline.delete(input.serverName);
    const changedAdded = [...new Set([...added, ...granted])].sort((left, right) => left.localeCompare(right));
    if (changedAdded.length === 0 && removed.length === 0) return null;
    return record({
      sessionId: input.sessionId,
      source: 'session-call',
      serverName: input.serverName,
      added: changedAdded,
      removed,
    });
  };

  return {
    openSession(input: McpOpenSessionInput): void {
      // 已存在的会话（恢复会话）保留自己的视图，忽略派生来源
      if (sessions.has(input.sessionId)) return;
      sessions.add(input.sessionId);
      seedSession(input.sessionId, input.seedSessionId);
    },

    syncCatalog(entries: readonly McpServerToolCatalogEntry[]): McpToolViewChangeRecord[] {
      const changes: McpToolViewChangeRecord[] = [];
      const nextServers = new Set(entries.map((entry) => entry.serverName));
      for (const serverName of [...catalog.keys()]) {
        if (!nextServers.has(serverName)) removeServer(serverName, changes);
      }
      for (const entry of entries) {
        if (catalog.has(entry.serverName)) updateServer(entry, changes);
        else addServer(entry, changes);
      }
      return changes;
    },

    beginCall(input: McpToolCallBeginInput): void {
      const current = inFlight.get(input.serverName) ?? 0;
      // 窗口首调用固化基线，窗口内后续调用不再覆盖
      if (current === 0) callBaseline.set(input.serverName, new Set(input.toolNames));
      inFlight.set(input.serverName, current + 1);
    },

    endCall(input: McpToolCallEndInput): McpToolViewChangeRecord | null {
      return finishCall(input);
    },

    getVisibleTools(sessionId: string): McpVisibleToolRef[] {
      const visible: McpVisibleToolRef[] = [];
      for (const [serverName, toolNames] of catalog) {
        const table = scoped.get(serverName);
        for (const toolName of toolNames) {
          const sessionIds = table?.get(toolName);
          if (sessionIds && !sessionIds.has(sessionId)) continue;
          visible.push({ serverName, toolName });
        }
      }
      return visible.sort((left, right) => {
        const serverOrder = left.serverName.localeCompare(right.serverName);
        return serverOrder !== 0 ? serverOrder : left.toolName.localeCompare(right.toolName);
      });
    },

    getChangeRecords(): readonly McpToolViewChangeRecord[] {
      return [...records];
    },
  };
}
