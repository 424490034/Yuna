/**
 * acpMcpStartup — ACP 会话的 MCP 启动窗口
 * ACP 客户端创建会话时，把平台 MCP 的建连/工具预热放进 `mcp.startupTimeoutMs` 窗口：
 * - 窗口内完成：工具立即可用
 * - 窗口到期：会话创建不被慢 server 阻塞
 * - 会话在窗口外被关闭：迟到连接由本模块关闭，不留孤儿连接/进程
 */

import { aiLogger } from '../../logger';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { isAcpMcpServerExposed } from '../../codeCliAcp/acpMcpServersCore';
import { McpClientRuntime } from './McpClientRuntime';
import { readMcpStartupTimeoutMsSetting } from './mcpStartupSettings';
import { resolveMcpStartupTimeoutMs, runMcpStartupWindow } from './mcpStartupCore';

/** 单个 ACP 会话的启动跟踪状态 */
interface AcpMcpStartupState {
  /** 会话是否已取消（会话关闭/删除） */
  cancelled: boolean;
  /** 本次启动前处于未连接状态的 server（取消时需要关闭其迟到连接） */
  pendingServerIds: Set<string>;
  /** 窗口内已完成启动的 server */
  startedServerIds: Set<string>;
}

/** 进行中的 ACP MCP 启动 */
const activeStartups = new Map<string, AcpMcpStartupState>();

/** 读取启用中的 MCP server id 列表（跳过内置 server：inMemory transport 不走建连窗口） */
async function listStartupServerIds(declaredServerIds?: readonly string[]): Promise<string[]> {
  try {
    const servers = await McpServerStore.getAll();
    const declared = declaredServerIds ? new Set(declaredServerIds) : null;
    return servers
      .filter(isAcpMcpServerExposed)
      .filter((server) => !declared || declared.has(server.id))
      .map((server) => server.id);
  } catch (error) {
    aiLogger.warn('[acp-mcp] 读取 MCP server 列表失败，跳过启动窗口:', error);
    return [];
  }
}

/** 关闭取消会话遗留的迟到连接（仅关闭本次启动涉及的 server） */
async function closeLateConnections(state: AcpMcpStartupState, force = false): Promise<void> {
  // info 迟到任务可能已从 pending 移入 started：两者并集都要关闭
  const targets = new Set([...state.pendingServerIds, ...state.startedServerIds]);
  for (const serverId of targets) {
    try {
      // info force=true 时任务刚落定，运行态缓存可能尚未刷新，直接断开兜底
      if (!force) {
        const info = McpClientRuntime.getRuntimeInfo(serverId);
        if (info.status !== 'connected' && info.status !== 'connecting' && info.status !== 'reconnecting') {
          continue;
        }
      }
      await McpClientRuntime.disconnect(serverId);
    } catch (error) {
      aiLogger.warn(`[acp-mcp] 关闭迟到连接失败 ${serverId}:`, error);
    }
  }
}

/**
 * 启动 ACP 会话的 MCP 预热（有界等待）
 * @param sessionKey ACP 会话键（threadId）
 * @param timeoutMs 覆盖窗口（缺省读设置/env）
 * @param declaredServerIds 客户端声明随会话下发的 server id（缺省表示全部启用项）
 */
export async function startAcpMcpStartup(
  sessionKey: string,
  timeoutMs?: number,
  declaredServerIds?: readonly string[],
): Promise<void> {
  if (activeStartups.has(sessionKey)) {
    return;
  }
  const state: AcpMcpStartupState = {
    cancelled: false,
    pendingServerIds: new Set(),
    startedServerIds: new Set(),
  };
  activeStartups.set(sessionKey, state);
  let windowTimedOut = false;
  let totalLate = 0;
  let settledLate = 0;
  try {
    const serverIds = await listStartupServerIds(declaredServerIds);
    if (serverIds.length === 0 || state.cancelled) {
      return;
    }
    const windowMs = timeoutMs ?? resolveMcpStartupTimeoutMs(readMcpStartupTimeoutMsSetting());
    const tasks = serverIds.map(async (serverId) => {
      const before = McpClientRuntime.getRuntimeInfo(serverId);
      if (before.status !== 'connected') {
        state.pendingServerIds.add(serverId);
      }
      const result = await McpClientRuntime.connect(serverId);
      if (result.status === 'connected') {
        state.startedServerIds.add(serverId);
        state.pendingServerIds.delete(serverId);
      }
      return result;
    });
    const window = await runMcpStartupWindow({
      tasks,
      timeoutMs: windowMs,
      onLateSettled: (settled) => {
        settledLate += 1;
        // info 会话已关闭：迟到任务落地后立即关闭连接，避免孤儿连接/进程
        if (state.cancelled) {
          void closeLateConnections(state, true).finally(() => {
            if (settled.status === 'rejected') {
              aiLogger.warn('[acp-mcp] 迟到连接失败（会话已关闭）:', settled.reason);
            }
          });
        }
        // info 全部迟到任务已落定：清除跟踪状态
        if (totalLate > 0 && settledLate >= totalLate && !state.cancelled) {
          activeStartups.delete(sessionKey);
        }
      },
    });
    windowTimedOut = window.timedOut;
    totalLate = window.pending.length;
    if (totalLate > 0 && settledLate >= totalLate && !state.cancelled) {
      activeStartups.delete(sessionKey);
    }
    if (window.timedOut) {
      aiLogger.info(`[acp-mcp] MCP 启动窗口 ${windowMs}ms 到期，${window.pending.length} 个 server 转后台完成`);
    }
  } catch (error) {
    aiLogger.warn('[acp-mcp] 启动窗口执行失败:', error);
  } finally {
    // info 窗口外仍有在途任务时必须保留跟踪状态，供会话关闭时 cancel 关闭迟到连接
    if (!state.cancelled && !windowTimedOut) {
      activeStartups.delete(sessionKey);
    }
  }
}

/**
 * 取消 ACP 会话的 MCP 启动（会话关闭/删除时调用）
 * 已开始的迟到连接会在其落定后关闭；调用幂等。
 * @param sessionKey ACP 会话键（threadId）
 */
export function cancelAcpMcpStartup(sessionKey: string): void {
  const state = activeStartups.get(sessionKey);
  if (!state) {
    return;
  }
  state.cancelled = true;
  activeStartups.delete(sessionKey);
  void closeLateConnections(state);
}
