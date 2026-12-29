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
  type BuiltinLazyWaitResult,
} from './mcpBuiltinLazyCore';
import { createBuiltinPrewarmScheduler } from './mcpBuiltinPrewarmCore';
import {
  clearBuiltinToolCatalog,
  invalidateBuiltinToolCatalog,
  reconcileBuiltinToolCatalog,
  recordBuiltinToolSnapshot,
  resolveBuiltinToolSnapshot,
} from './mcpBuiltinToolCatalogService';
import { resolveMcpStartupTimeoutMs, runMcpStartupWindow } from './mcpStartupCore';
import { readMcpStartupTimeoutMsSetting } from './mcpStartupSettings';
import { McpClientRuntime } from './McpClientRuntime';
import type { BuiltinId } from './builtins/types';
import type {
  McpBuiltinLazyStateInfo,
  McpServerConfig,
} from './types';

// info 工具调用等待内置 server 就绪的有界超时（超时显式失败，底层连接继续供后续复用）
export const MCP_BUILTIN_TOOL_READY_TIMEOUT_MS = 30_000;

// info 显式工具发现请求的有界超时（设置页拉取工具列表）
export const MCP_BUILTIN_DISCOVERY_TIMEOUT_MS = 5_000;

// info 内置工具就绪状态（non-builtin 不参与按需等待）
export interface McpBuiltinToolsReadiness {
  // info 就绪状态：not-builtin 表示外部 server 无需等待
  state: 'ready' | 'failed' | 'timeout' | 'not-builtin';
  // info 失败原因（failed 时有效）
  error?: string;
  // info 工具数量（ready 时有效）
  toolCount?: number;
}

// info 批量确保的显式结果（ready/failed/timedOut 均为 serverId）
export interface BuiltinServersEnsureSummary {
  // info 目标内置 server 总数
  total: number;
  // info 窗口内就绪的 serverId
  ready: string[];
  // info 窗口内连接失败的 serverId
  failed: string[];
  // info 窗口到期仍未就绪的 serverId（后台继续就绪）
  timedOut: string[];
}

// info 本服务创建/接管的内置实例（关闭时逐一释放）
const managedBuiltinIds = new Set<BuiltinId>();

// info 工具列表变更监听是否已安装
let listenerInstalled = false;

// info 工具列表变更合并窗口（ms）：启动/批量连接时多个 server 同帧上报，逐条全量 reconcile 会退化为 O(n²)
const TOOL_LIST_SYNC_COALESCE_MS = 60;

// info 待执行的合并同步定时器
let toolSyncTimer: ReturnType<typeof setTimeout> | null = null;

// info 是否有未被同步消费的新变更
let toolSyncPending = false;

// info 是否正在执行一次合并同步（期间的新变更留到下一轮）
let toolSyncRunning = false;

// info 安排一次合并后的工具注册表同步：同一窗口内多次变更只执行一次全量 reconcile
function scheduleToolRegistrySync(): void {
  toolSyncPending = true;
  if (toolSyncRunning || toolSyncTimer !== null) {
    return;
  }
  toolSyncTimer = setTimeout(() => {
    toolSyncTimer = null;
    void runToolRegistrySync();
  }, TOOL_LIST_SYNC_COALESCE_MS);
}

// info 执行合并同步：期间到来的变更在收尾后合并补跑一次，保证最终一致
async function runToolRegistrySync(): Promise<void> {
  if (toolSyncRunning) {
    return;
  }
  toolSyncRunning = true;
  toolSyncPending = false;
  try {
    const { syncMcpToolsToRegistry } = await import('./McpToolAdapter');
    await syncMcpToolsToRegistry();
  } catch {
    // info 同步失败留待下一轮 reconcile：重新标记待同步并重排
    toolSyncPending = true;
  } finally {
    toolSyncRunning = false;
    if (toolSyncPending) {
      scheduleToolRegistrySync();
    }
  }
}

// info 按需连接服务是否已初始化（避免每次 ensure 重复写启动日志）
let serviceInitialized = false;

// info 连接失败统一失效工具快照，避免继续暴露旧工具
function failBuiltinConnect(serverId: string, error: string): BuiltinLazyConnectOutcome {
  invalidateBuiltinToolCatalog(serverId);
  return { ok: false, error };
}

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
      return failBuiltinConnect(
        serverId,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  if (!BuiltinMcpRegistry.has(builtinId)) {
    const created = await BuiltinMcpRegistry.getOrCreate(builtinId);
    if (!created) {
      return failBuiltinConnect(
        serverId,
        `内置 server ${config.name} 无可用创建工厂`,
      );
    }
  }

  const result = await McpClientRuntime.connectBuiltin(serverId);
  if (result.status !== 'connected') {
    return failBuiltinConnect(serverId, result.error ?? `连接状态 ${result.status}`);
  }

  try {
    const { registerMcpTools } = await import('./McpToolAdapter');
    await registerMcpTools(serverId);
  } catch (error) {
    return failBuiltinConnect(
      serverId,
      `注册工具失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const tools = McpClientRuntime.getTools(serverId);
  recordBuiltinToolSnapshot(serverId, tools);
  return { ok: true, toolCount: tools.length };
}

// info 按需连接协调器（模块级单例）
const coordinator: BuiltinLazyCoordinator = createBuiltinLazyCoordinator({
  connect: connectBuiltinForLazy,
});

// info 列出已启用且活跃的内置 server 配置
async function listEnabledBuiltinServers(): Promise<McpServerConfig[]> {
  const servers = await McpServerStore.getAll();
  return servers.filter(
    (server: McpServerConfig) =>
      Boolean(server.isBuiltin && server.builtinId) &&
      server.isActive !== false &&
      isBuiltinServerEnabled(server.builtinId, server.autoStart),
  );
}

// info 空闲预热执行体：先回填持久快照，再逐批复用单飞连接
async function runBuiltinPrewarm(signal: AbortSignal): Promise<void> {
  const targets = await listEnabledBuiltinServers();
  if (signal.aborted || targets.length === 0) {
    return;
  }
  // info 预填已知工具快照，连接期间首轮列表也能立即返回真实工具
  await Promise.allSettled(
    targets.map((server) => resolveBuiltinToolSnapshot(server.id, server)),
  );
  if (signal.aborted) {
    return;
  }
  // info 逐批预热，避免与其他后台任务抢占
  const concurrency = 2;
  for (let index = 0; index < targets.length; index += concurrency) {
    if (signal.aborted) {
      return;
    }
    const batch = targets.slice(index, index + concurrency);
    await Promise.allSettled(
      batch.map((server) => ensureBuiltinServerReady(server.id)),
    );
  }
  if (!signal.aborted) {
    aiLogger.info(`[MCPBuiltinLazy] 空闲预热完成 ${targets.length} 个内置 server`);
  }
}

// info 空闲预热调度器（单飞、可取消）
const prewarmScheduler = createBuiltinPrewarmScheduler({ run: runBuiltinPrewarm });

// info 安排空闲预热（配置/运行时就绪后由生命周期调用，不阻塞启动）
export function scheduleBuiltinPrewarm(delayMs?: number): void {
  prewarmScheduler.schedule(delayMs);
}

// info 取消空闲预热（关闭或配置变更时调用）
export function cancelBuiltinPrewarm(): void {
  prewarmScheduler.cancel();
}

// info 安装工具列表变更监听（一次即可，拉取式 reconcile）
function installToolListListener(): void {
  if (listenerInstalled) {
    return;
  }
  listenerInstalled = true;
  McpClientRuntime.setOnToolListChanged(() => {
    // info 合并同帧多 server 的变更，避免每个连接都触发一次全量 reconcile
    scheduleToolRegistrySync();
  });
}

// info 初始化按需连接服务（只安装监听，不连接任何内置 server）
export function initMcpBuiltinLazyService(): void {
  if (serviceInitialized) {
    return;
  }
  serviceInitialized = true;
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

// info 在有界窗口内等待内置 server 就绪：超时不取消底层连接，显式返回 timeout
export async function ensureBuiltinServerReadyWithin(
  serverId: string,
  timeoutMs: number,
  options?: { force?: boolean },
): Promise<BuiltinLazyWaitResult> {
  initMcpBuiltinLazyService();
  return coordinator.ensureWithin(serverId, timeoutMs, options);
}

// info 工具发现入口：内置 server 有界等待就绪，外部 server 不参与按需等待
export async function ensureBuiltinServerToolsReady(
  serverId: string,
  timeoutMs: number = MCP_BUILTIN_DISCOVERY_TIMEOUT_MS,
): Promise<McpBuiltinToolsReadiness> {
  initMcpBuiltinLazyService();
  const config = await McpServerStore.getById(serverId);
  if (!config?.isBuiltin || !config.builtinId) {
    return { state: 'not-builtin' };
  }
  return coordinator.ensureWithin(serverId, timeoutMs);
}

// info 连接所有已启用的内置 server（autoStart 或用户显式启用）
// info 有界等待：窗口内完成的立即可用，窗口外继续后台完成，不阻塞调用方
// info wait=false 时仅派发后台连接并立即返回，供首轮工具列表避免等待窗口
// info 显式返回 ready/failed/timedOut：超时不再静默缺工具，调用方可据此提示
export async function ensureEnabledBuiltinServers(options?: {
  windowMs?: number;
  force?: boolean;
  wait?: boolean;
}): Promise<BuiltinServersEnsureSummary> {
  initMcpBuiltinLazyService();
  const summary: BuiltinServersEnsureSummary = {
    total: 0,
    ready: [],
    failed: [],
    timedOut: [],
  };
  const targets = await listEnabledBuiltinServers();
  summary.total = targets.length;
  // info 按活跃集合收敛快照，配置移除的 server 立即不再暴露
  reconcileBuiltinToolCatalog(targets.map((server) => server.id));
  if (targets.length === 0) {
    return summary;
  }
  // info 首轮列表不等待连接：已就绪记账，未就绪只派发并立即返回
  if (options?.wait === false) {
    for (const server of targets) {
      const state = coordinator.getState(server.id);
      if (state.state === 'ready') {
        summary.ready.push(server.id);
        continue;
      }
      if (state.state === 'failed') {
        summary.failed.push(server.id);
        continue;
      }
      void ensureBuiltinServerReady(server.id, { force: options?.force }).catch(
        () => undefined,
      );
      summary.timedOut.push(server.id);
    }
    if (summary.timedOut.length > 0) {
      aiLogger.info(
        `[MCPBuiltinLazy] 首轮工具列表不等待内置连接：${summary.timedOut.join(', ')}（后台继续就绪）`,
      );
    }
    return summary;
  }
  const windowMs =
    options?.windowMs ?? resolveMcpStartupTimeoutMs(readMcpStartupTimeoutMsSetting());
  // info 任务结果携带 serverId，窗口外未完成的由 pending 反查
  interface EnsureTaskResult {
    // info server id
    serverId: string;
    // info 按需连接状态
    result: McpBuiltinLazyStateInfo;
  }
  const taskServerIds = new Map<Promise<EnsureTaskResult>, string>();
  const tasks = targets.map((server: McpServerConfig) => {
    const task = ensureBuiltinServerReady(server.id, { force: options?.force }).then(
      (result): EnsureTaskResult => ({ serverId: server.id, result }),
      (error): EnsureTaskResult => ({
        serverId: server.id,
        result: { state: 'failed', error: error instanceof Error ? error.message : String(error) },
      }),
    );
    taskServerIds.set(task, server.id);
    return task;
  });
  const window = await runMcpStartupWindow({
    tasks,
    timeoutMs: windowMs,
    // info 窗口外迟到的连接由 connectBuiltinForLazy 直接注册工具，这里只做可观测
    onLateSettled: (settled) => {
      if (settled.status === 'fulfilled' && settled.value.result.state === 'ready') {
        aiLogger.info(
          `[MCPBuiltinLazy] ${settled.value.serverId} 窗口外就绪（工具已注册）`,
        );
      }
    },
  });
  for (const settled of window.results) {
    if (settled.status === 'fulfilled' && settled.value.result.state === 'ready') {
      summary.ready.push(settled.value.serverId);
    } else {
      const failedId =
        settled.status === 'fulfilled' ? settled.value.serverId : 'unknown';
      summary.failed.push(failedId);
    }
  }
  for (const pending of window.pending) {
    const serverId = taskServerIds.get(pending);
    if (serverId) {
      summary.timedOut.push(serverId);
    }
  }
  if (summary.failed.length > 0) {
    aiLogger.warn(
      `[MCPBuiltinLazy] 内置 server 连接失败：${summary.failed.join(', ')}`,
    );
  }
  if (summary.timedOut.length > 0) {
    aiLogger.info(
      `[MCPBuiltinLazy] 发现窗口 ${windowMs}ms 内未就绪：${summary.timedOut.join(', ')}（后台继续就绪）`,
    );
  }
  return summary;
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
  recordBuiltinToolSnapshot(serverId, McpClientRuntime.getTools(serverId));
}

// info 外部连接失败时同步状态并失效工具快照
export function markBuiltinServerFailed(
  serverId: string,
  error: string,
  builtinId?: string,
): void {
  if (builtinId) {
    managedBuiltinIds.add(builtinId as BuiltinId);
  }
  invalidateBuiltinToolCatalog(serverId);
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

// info 关闭按需连接服务：取消空闲预热、断开内置连接并释放已创建的注册表实例
export async function shutdownBuiltinLazyService(): Promise<void> {
  // info 先取消定时器与执行中的预热，避免关闭后继续连接
  cancelBuiltinPrewarm();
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
  // info 释放首轮工具快照，避免关闭后残留
  clearBuiltinToolCatalog();
}
