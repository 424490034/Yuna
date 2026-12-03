/**
 * mcpSessionToolViewCore — MCP 会话级工具视图纯核心
 *
 * 视图状态全部驻留内存，不触碰工具定义缓存与提示词参数；
 * 调用方在每轮装配工具前同步服务器目录，再按会话键读取可见工具。
 */

import {
  addServer,
  finishCall,
  removeServer,
  seedSession,
  updateServer,
} from './mcpSessionToolViewCatalogCore';
import { sweepExpiredCalls } from './mcpSessionToolViewLease';
import {
  closeSessionState,
  createViewState,
  grantSessionState,
  openSessionState,
  touchSession,
  type McpViewState,
} from './mcpSessionToolViewState';
import {
  type McpOpenSessionInput,
  type McpServerToolCatalogEntry,
  type McpSessionToolViewOptions,
  type McpSessionToolViewStore,
  type McpToolCallBeginInput,
  type McpToolCallEndInput,
  type McpToolGrant,
  type McpToolViewChangeRecord,
  type McpVisibleToolRef,
} from './mcpSessionToolViewTypes';

/**
 * 创建会话级工具视图存储
 *
 * @param options 时钟、容量与调用租约选项
 * @returns 视图存储实例
 */
export function createMcpSessionToolViewStore(
  options: McpSessionToolViewOptions = {},
): McpSessionToolViewStore {
  const state: McpViewState = createViewState(options);

  return {
    openSession(input: McpOpenSessionInput): void {
      // 已存在的会话（恢复会话）保留自己的视图，忽略派生来源
      if (!openSessionState(state, input.sessionId)) return;
      seedSession(state, input.sessionId, input.seedSessionId);
    },

    closeSession(sessionKey: string): McpToolGrant[] {
      return closeSessionState(state, sessionKey);
    },

    grantSession(sessionKey: string, grants: readonly McpToolGrant[]): McpToolGrant[] {
      return grantSessionState(state, sessionKey, grants);
    },

    getIssuer(): string {
      return state.issuer;
    },

    syncCatalog(entries: readonly McpServerToolCatalogEntry[]): McpToolViewChangeRecord[] {
      sweepExpiredCalls(state);
      const changes: McpToolViewChangeRecord[] = [];
      const nextServers = new Set(entries.map((entry) => entry.serverName));
      for (const serverName of [...state.catalog.keys()]) {
        if (!nextServers.has(serverName)) removeServer(state, serverName, changes);
      }
      for (const entry of entries) {
        if (state.catalog.has(entry.serverName)) updateServer(state, entry, changes);
        else addServer(state, entry, changes);
      }
      return changes;
    },

    beginCall(input: McpToolCallBeginInput): void {
      sweepExpiredCalls(state);
      touchSession(state, input.sessionId);
      const list = state.calls.get(input.serverName) ?? [];
      // 每次调用记录自己的基线，重叠窗口互不覆盖
      list.push({
        id: state.nextCallId++,
        sessionId: input.sessionId,
        baseline: new Set(input.toolNames),
        startedAt: state.now(),
      });
      state.calls.set(input.serverName, list);
    },

    endCall(input: McpToolCallEndInput): McpToolViewChangeRecord | null {
      sweepExpiredCalls(state);
      return finishCall(state, input);
    },

    getVisibleTools(sessionId: string): McpVisibleToolRef[] {
      sweepExpiredCalls(state);
      touchSession(state, sessionId);
      const visible: McpVisibleToolRef[] = [];
      for (const [serverName, toolNames] of state.catalog) {
        const table = state.scoped.get(serverName);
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
      return [...state.records];
    },
  };
}
