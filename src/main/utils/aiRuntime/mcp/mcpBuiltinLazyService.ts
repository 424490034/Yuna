// info 内置 MCP 按需连接服务
// info 启动期不连接；首次使用、打开设置或工具发现时按需创建并连接，保持既有工具发现/调用契约

import { aiLogger } from '../../logger';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { isBuiltinServerEnabled } from './builtins/builtinSettings';
import { BuiltinMcpRegistry } from './builtins/registry';
import {
  createBuiltinLazyCoordinator,
  type BuiltinLazyConnectContext,
  type BuiltinLazyConnectOutcome,
  type BuiltinLazyCoordinator,
} from './mcpBuiltinLazyCore';
import { resolveMcpStartupTimeoutMs, runMcpStartupWindow } from './mcpStartupCore';
import { readMcpStartupTimeoutMsSetting } from './mcpStartupSettings';
import { McpClientRuntime } from './McpClientRuntime';
import type { BuiltinId } from './builtins/types';
import type {
  McpBuiltinLazyStateInfo,
  McpServerConfig,
} from './types';

// info 本服务创建/接管的内置实例（关闭时逐一释放）
const managedBuiltinIds = new Set<BuiltinId>();

// info 工具列表变更监听是否已安装
let listenerInstalled = false;

// info 实际连接单个内置 server：创建实例 → 连接 → 注册工具
async function connectBuiltinForLazy(
  serverId: string,
  context?: BuiltinLazyConnectContext,
): Promise<BuiltinLazyConnectOutcome> {
  const config = await McpServerStore.getById(serverId);
  if (!config?.isBuiltin || !config.builtinId) {
    return { ok: false, error: '非内置 server 不支持按需连接' };
  }
  const builtinId = config.builtinId as BuiltinId;
  managedBuiltinIds.add(builtinId);

  // info 失败重试必须重建实例：inMemory transport 已可能被上一次连接消费
  if (context?.retry) {
    try {
      if (McpClientRuntime.getRuntimeInfo(serverId).status !== 'disconnected') {
        await McpClientRuntime.disconnect(serverId);
      }
      if (BuiltinMcpRegistry.has(builtinId)) {
        await BuiltinMcpRegistry.recreate(builtinId);
      }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (!BuiltinMcpRegistry.has(builtinId)) {
    const created = await BuiltinMcpRegistry.getOrCreate(builtinId);
    if (!created) {
      return { ok: false, error: `内置 server ${config.name} 无可用创建工厂` };
    }
  }

  const result = await McpClientRuntime.connectBuiltin(serverId);
  if (result.status !== 'connected') {
    return { ok: false, error: result.error ?? `连接状态 ${result.status}` };
  }

  try {
    const { registerMcpTools } = await import('./McpToolAdapter');
    await registerMcpTools(serverId);
  } catch (error) {
    return {
      ok: false,
      error: `注册工具失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  return { ok: true, toolCount: McpClientRuntime.getTools(serverId).length };
}

// info 按需连接协调器（模块级单例）
const coordinator: BuiltinLazyCoordinator = createBuiltinLazyCoordinator({
  connect: connectBuiltinForLazy,
});

// info 安装工具列表变更监听（一次即可，拉取式 reconcile）
function installToolListListener(): void {
  if (listenerInstalled) {
    return;
  }
  listenerInstalled = true;
  McpClientRuntime.setOnToolListChanged(() => {
    void import('./McpToolAdapter')
      .then(({ syncMcpToolsToRegistry }) => syncMcpToolsToRegistry())
      .catch(() => {
        // info 同步失败留待下一轮 reconcile
      });
  });
}

// info 初始化按需连接服务（只安装监听，不连接任何内置 server）
export function initMcpBuiltinLazyService(): void {
  installToolListListener();
  aiLogger.info('[MCPBuiltinLazy] 按需连接服务已初始化（启动期不预连接）');
}

// info 确保单个内置 server 就绪（并发首用单飞，失败按冷却退避，force 强制重试）
export async function ensureBuiltinServerReady(
  serverId: string,
  options?: { force?: boolean },
): Promise<McpBuiltinLazyStateInfo> {
  initMcpBuiltinLazyService();
  return coordinator.ensure(serverId, options);
}

// info 连接所有已启用的内置 server（autoStart 或用户显式启用）
// info 有界等待：窗口内完成的立即可用，窗口外继续后台完成，不阻塞调用方
export async function ensureEnabledBuiltinServers(options?: {
  windowMs?: number;
  force?: boolean;
}): Promise<void> {
  initMcpBuiltinLazyService();
  const servers = await McpServerStore.getAll();
  const targets = servers.filter(
    (server: McpServerConfig) =>
      Boolean(server.isBuiltin && server.builtinId) &&
      server.isActive !== false &&
      isBuiltinServerEnabled(server.builtinId, server.autoStart),
  );
  if (targets.length === 0) {
    return;
  }
  const windowMs =
    options?.windowMs ?? resolveMcpStartupTimeoutMs(readMcpStartupTimeoutMsSetting());
  const tasks = targets.map((server: McpServerConfig) =>
    ensureBuiltinServerReady(server.id, { force: options?.force }),
  );
  const window = await runMcpStartupWindow({ tasks, timeoutMs: windowMs });
  if (window.timedOut) {
    aiLogger.info(
      `[MCPBuiltinLazy] 启动窗口 ${windowMs}ms 到期，${window.pending.length} 个内置 server 转后台就绪`,
    );
  }
}

// info 重建并重连内置 server（失败重试入口：inMemory transport 一次性消费，必须重建实例）
export async function retryBuiltinServerReady(
  serverId: string,
): Promise<McpBuiltinLazyStateInfo> {
  initMcpBuiltinLazyService();
  const config = await McpServerStore.getById(serverId);
  if (!config?.isBuiltin || !config.builtinId) {
    return { state: 'failed', error: '仅内置 server 支持按需重连' };
  }
  const builtinId = config.builtinId as BuiltinId;
  managedBuiltinIds.add(builtinId);
  try {
    // info 先断旧连接再重建实例，避免旧 client 指向已关闭的 transport
    if (McpClientRuntime.getRuntimeInfo(serverId).status !== 'disconnected') {
      await McpClientRuntime.disconnect(serverId);
    }
    await BuiltinMcpRegistry.recreate(builtinId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    coordinator.markFailed(serverId, message);
    return coordinator.getState(serverId);
  }
  coordinator.reset(serverId);
  return coordinator.ensure(serverId, { force: true });
}

// info 外部已完成连接时同步状态（如按需启停流程）
export function markBuiltinServerReady(
  serverId: string,
  toolCount?: number,
  builtinId?: string,
): void {
  if (builtinId) {
    managedBuiltinIds.add(builtinId as BuiltinId);
  }
  coordinator.markReady(serverId, toolCount);
}

// info 外部连接失败时同步状态
export function markBuiltinServerFailed(
  serverId: string,
  error: string,
  builtinId?: string,
): void {
  if (builtinId) {
    managedBuiltinIds.add(builtinId as BuiltinId);
  }
  coordinator.markFailed(serverId, error);
}

// info 读取全部内置 server 按需连接状态
export function getBuiltinLazyStates(): Record<string, McpBuiltinLazyStateInfo> {
  return coordinator.getAllStates();
}

// info 重置单个或全部按需连接状态（不含实际断连）
export function resetBuiltinLazyState(serverId?: string): void {
  coordinator.reset(serverId);
}

// info 关闭按需连接服务：断开内置连接并释放已创建的注册表实例
export async function shutdownBuiltinLazyService(): Promise<void> {
  for (const [serverId, info] of Object.entries(coordinator.getAllStates())) {
    if (info.state === 'idle') {
      continue;
    }
    try {
      if (McpClientRuntime.getRuntimeInfo(serverId).status !== 'disconnected') {
        await McpClientRuntime.disconnect(serverId);
      }
    } catch (error) {
      aiLogger.warn(`[MCPBuiltinLazy] 关闭内置 server 连接失败 ${serverId}: ${String(error)}`);
    }
  }

  for (const builtinId of managedBuiltinIds) {
    try {
      await BuiltinMcpRegistry.remove(builtinId);
    } catch (error) {
      aiLogger.warn(`[MCPBuiltinLazy] 释放内置 server 失败 ${builtinId}: ${String(error)}`);
    }
  }

  managedBuiltinIds.clear();
  coordinator.reset();
}
