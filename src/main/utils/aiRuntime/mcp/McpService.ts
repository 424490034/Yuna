// info MCP 管理器核心业务服务
// info 编排 CRUD + 真实 MCP 连接 / 工具发现 / 健康检查

import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { McpClientRuntime, type McpGetPromptInput } from './McpClientRuntime';
import { refreshShellEnv } from './transport/index';
import { BuiltinMcpRegistry } from './builtins/registry';
import { setOnDemandBuiltinEnabled } from './builtins/builtinSettings';
import {
  registerMcpTools,
  unregisterMcpTools,
  syncMcpToolsToRegistry,
} from './McpToolAdapter';
import type {
  McpServerConfig,
  CreateMcpServerParams,
  UpdateMcpServerParams,
  McpListResponse,
  McpServerRuntimeInfo,
  McpServerSummary,
} from './types';
import {
  resolveInitialOAuthScope,
  shouldPersistOAuthToConfig,
} from './mcpOAuthScopeCore';
import {
  runMcpReauthorize,
  runMcpUnauthorize,
  type McpAuthOperationResult,
} from './mcpAuthGovernanceCore';
import { aiLogger } from '../../logger';
import { resolveMcpStartupTimeoutMs, runMcpStartupWindow } from './mcpStartupCore';
import { readMcpStartupTimeoutMsSetting } from './mcpStartupSettings';
import {
  cancelBuiltinPrewarm,
  ensureEnabledBuiltinServers,
  getBuiltinLazyStates,
  initMcpBuiltinLazyService,
  markBuiltinServerFailed,
  markBuiltinServerReady,
  resetBuiltinLazyState,
  retryBuiltinServerReady,
  scheduleBuiltinPrewarm,
  shutdownBuiltinLazyService,
} from './mcpBuiltinLazyService';
import { invalidateBuiltinToolCatalog } from './mcpBuiltinToolCatalogService';

// info 获取所有 server（配置 + 运行时状态）
// info 单向可见:过滤 IDE 专属临时 server(ide. 前缀),平台管理页零感知
export async function getMcpList(workspaceRoot?: string | null): Promise<McpListResponse> {
  const servers = await McpServerStore.getAll(workspaceRoot);
  const runtimes = McpClientRuntime.getAllRuntimeInfos();
  const visibleRuntimes: Record<string, McpServerRuntimeInfo> = {};
  for (const [serverId, info] of Object.entries(runtimes)) {
    if (!serverId.startsWith('ide.')) visibleRuntimes[serverId] = info;
  }
  // info 内置 server 按需连接状态：未出现的补 idle，管理页可区分未连接与连接中/失败
  const builtinConnections = getBuiltinLazyStates();
  for (const server of servers) {
    if (server.isBuiltin && !builtinConnections[server.id]) {
      builtinConnections[server.id] = { state: 'idle' };
    }
  }
  return { servers, runtimes: visibleRuntimes, builtinConnections };
}

// info 添加 server
export async function addMcpServer(
  params: CreateMcpServerParams,
): Promise<McpServerConfig> {
  // info 失效 shell 环境缓存：用户常在安装 CLI 后新增 server，确保 stdio 命令解析用最新 PATH
  // info 缓存置空同步生效，紧随的连接经并发去重复用同一次刷新结果
  void refreshShellEnv().catch(() => {});
  return McpServerStore.createConfig(params);
}

// info 更新 server
export async function updateMcpServer(
  serverId: string,
  patch: UpdateMcpServerParams,
): Promise<void> {
  // info 内置/插件托管 server 纵深防御：禁止修改（修复防御顺序：校验必须先于断连/注销等破坏性操作，
  // 否则插件 server 校验抛错时连接已被断、工具已被注销且无法自愈）
  const config = await McpServerStore.getById(serverId);
  if (config?.isBuiltin) {
    throw new Error('内置 server 不可修改');
  }
  if (serverId.startsWith('plugin-mcp:')) {
    throw new Error('插件托管 server 不可修改（由插件运行时管理）');
  }

  // info 如果已连接，先断开再更新配置
  const runtimeInfo = McpClientRuntime.getRuntimeInfo(serverId);
  if (runtimeInfo.status === 'connected' || runtimeInfo.status === 'connecting') {
    await McpClientRuntime.disconnect(serverId);
    await unregisterMcpTools(serverId);
  }

  await McpServerStore.updateConfig(serverId, patch);
  // info 保存后失效 shell 环境缓存（同 addMcpServer：确保重连用最新 PATH）
  void refreshShellEnv().catch(() => {});
}

// info 删除 server
export async function removeMcpServer(serverId: string): Promise<void> {
  // info 内置/插件托管 server 纵深防御：禁止删除（校验先于破坏性操作，同 updateMcpServer）
  const config = await McpServerStore.getById(serverId);
  if (config?.isBuiltin) {
    throw new Error('内置 server 不可删除');
  }
  if (serverId.startsWith('plugin-mcp:')) {
    throw new Error('插件托管 server 不可删除（由插件运行时管理）');
  }

  await McpClientRuntime.disconnect(serverId);
  await unregisterMcpTools(serverId);
  await McpServerStore.deleteConfig(serverId);
  // info 幽灵 runtime 清理（修复 getMcpList 继续返回已删除 server）：
  // disconnect 只断连接不清 servers Map 条目，已删除配置的 runtime 会永久残留
  McpClientRuntime.removeRuntimeEntry(serverId);
}

// info 运行时挂载选项
export interface MountMcpServerOptions {
  // info 覆盖同名挂载
  replace?: boolean;
  // info 显式 OAuth scope（优先于服务端广播）
  oauthScope?: string;
  // info 覆盖请求头
  headers?: Record<string, string>;
}

// info 运行时挂载入参
export interface MountMcpServerInput {
  // info server ID（挂载以该 id 为键）
  serverId: string;
  // info 显示名（缺省沿用配置名）
  name?: string;
  // info 完整配置（省略时读取现有配置）
  config?: CreateMcpServerParams;
  // info 挂载选项
  options?: MountMcpServerOptions;
}

// info 由配置与运行时状态组装摘要
function toServerSummary(
  serverId: string,
  name: string,
  origin: McpServerSummary['origin'],
): McpServerSummary {
  const info = McpClientRuntime.getRuntimeInfo(serverId);
  return {
    serverId,
    name,
    origin,
    status: info.status,
    ...(typeof info.toolCount === 'number' ? { toolCount: info.toolCount } : {}),
    ...(info.error ? { error: info.error } : {}),
  };
}

// info 运行时挂载 server：登记 → 连接 → 注册工具，失败完整回滚
export async function mountMcpServer(input: MountMcpServerInput): Promise<McpServerSummary> {
  const existing = await McpServerStore.getById(input.serverId);
  const base = input.config ?? existing;
  if (!base) {
    throw new Error('挂载失败：配置不存在');
  }
  const existingConfigIds = new Set((await McpServerStore.getAll()).map((item) => item.id));
  const now = Date.now();
  const createdAt = 'createdAt' in base && typeof base.createdAt === 'number' ? base.createdAt : now;
  const config: McpServerConfig = {
    ...base,
    id: input.serverId,
    name: input.name?.trim() || base.name,
    // info 挂载按显式指令激活，且视为已信任（会话拥有来源由调用方授权）
    isActive: true,
    isTrusted: true,
    isBuiltin: false,
    ...(input.options?.headers ? { headers: input.options.headers } : {}),
    createdAt,
    updatedAt: now,
  };
  const mounted = McpClientRuntime.mountServer(config, {
    existingConfigIds,
    ...(input.options?.replace ? { replace: true } : {}),
    ...(input.options?.oauthScope ? { oauthScope: input.options.oauthScope } : {}),
  });
  if (!mounted.ok) {
    throw new Error(`挂载失败：${mounted.error}`);
  }
  try {
    const info = await connectMcpServer(input.serverId);
    if (info.status !== 'connected') {
      throw new Error(info.error || '挂载连接失败');
    }
    await registerMcpTools(input.serverId);
    return toServerSummary(input.serverId, config.name, 'mounted');
  } catch (error) {
    // info 回滚：注销工具、断开连接、移出挂载登记表
    await unregisterMcpTools(input.serverId).catch(() => undefined);
    await McpClientRuntime.disconnect(input.serverId).catch(() => undefined);
    McpClientRuntime.unmountServer(input.serverId);
    McpClientRuntime.removeRuntimeEntry(input.serverId);
    throw error;
  }
}

// info 卸载挂载 server（配置/临时来源不可走此入口）
export async function unmountMcpServer(serverId: string): Promise<void> {
  if (!McpClientRuntime.hasMountedServer(serverId)) {
    throw new Error('仅挂载来源的 server 可卸载');
  }
  await unregisterMcpTools(serverId);
  await McpClientRuntime.disconnect(serverId);
  McpClientRuntime.unmountServer(serverId);
  McpClientRuntime.removeRuntimeEntry(serverId);
}

// info 列出运行时挂载 server
export function listMountedMcpServers(): McpServerSummary[] {
  return McpClientRuntime.listMountedServers().map((record) =>
    toServerSummary(record.serverId, record.name, 'mounted'),
  );
}

// info 描述单个 server（挂载/临时/配置任意来源）
export async function describeMcpServer(
  serverId: string,
): Promise<McpServerSummary | undefined> {
  const mounted = McpClientRuntime.getMountedConfig(serverId);
  if (mounted) return toServerSummary(serverId, mounted.name, 'mounted');
  const ephemeral = McpClientRuntime.getEphemeralConfig(serverId);
  if (ephemeral) return toServerSummary(serverId, ephemeral.name, 'ephemeral');
  const config = await McpServerStore.getById(serverId);
  if (!config) return undefined;
  return toServerSummary(serverId, config.name, 'config');
}

// info 连接 server
export async function connectMcpServer(
  serverId: string,
): Promise<McpServerRuntimeInfo> {
  // info 内置 server 纵深防御：禁止手动连接（内置恒连，由启动流程管理）
  const config = await McpServerStore.getById(serverId);
  if (config?.isBuiltin) {
    const info = McpClientRuntime.getRuntimeInfo(serverId);
    aiLogger.warn(`[McpService] 内置 server ${serverId} 不可手动连接`);
    return info;
  }

  const result = await McpClientRuntime.connect(serverId);

  // info 手动连接前解除重连风暴熔断（用户主动操作视为已知晓故障）
  McpClientRuntime.resetStormGuard(serverId);

  // info 连接成功后注册工具到 ToolRegistry
  if (result.status === 'connected') {
    try {
      await registerMcpTools(serverId);
      result.toolCount = McpClientRuntime.getTools(serverId).length;
    } catch (err) {
      aiLogger.error(`[McpService] 注册工具失败: ${String(err)}`);
    }
  }

  return result;
}

// info 首次使用/显式刷新入口:确保所有已启用的内置 server 就绪
// info 启动期不再调用；工具发现与设置打开时按需触发，窗口外继续后台就绪
export async function connectBuiltinServers(): Promise<void> {
  await ensureEnabledBuiltinServers();
}

// info 断开 server
export async function disconnectMcpServer(serverId: string): Promise<void> {
  // info 内置 server 纵深防御：禁止断开（内置恒连）
  const config = await McpServerStore.getById(serverId);
  if (config?.isBuiltin) {
    aiLogger.warn(`[McpService] 内置 server ${serverId} 不可断开`);
    return;
  }

  await unregisterMcpTools(serverId);
  await McpClientRuntime.disconnect(serverId);
}

// info 重启 server(断开→重连→注册工具,内置 server 不允许重启)
export async function restartMcpServer(serverId: string): Promise<McpServerRuntimeInfo> {
  const config = await McpServerStore.getById(serverId);
  if (config?.isBuiltin) {
    throw new Error('内置 server 不可手动重启');
  }

  await unregisterMcpTools(serverId);
  await McpClientRuntime.disconnect(serverId);
  const result = await McpClientRuntime.connect(serverId);
  if (result.status === 'connected') {
    try {
      await registerMcpTools(serverId);
      result.toolCount = McpClientRuntime.getTools(serverId).length;
    } catch (err) {
      aiLogger.error(`[McpService] 重启后注册工具失败: ${String(err)}`);
    }
  }
  return result;
}

// info pull-based reconcile 入口：同步 MCP 工具到 ToolRegistry
// info 用于 tools/list_changed 通知、管理后台手动刷新等场景
// info 相比 register/unregister 单 server 模式，reconcile 覆盖 server uninstall
// info 和 transient 失败保护（断连的 server 旧工具不被误删）
export async function refreshMcpToolRegistry(): Promise<void> {
  await syncMcpToolsToRegistry();
}

// info 启用/停用按需内置 server（如 GitHub CLI）
// info 启用：持久化启用标记 → 按需创建实例 → 连接并注册工具
// info 停用：注销工具 → 断开运行时 → 释放注册表实例，重启后保持停用
export async function setBuiltinServerEnabled(
  serverId: string,
  enabled: boolean,
): Promise<McpServerRuntimeInfo> {
  const config = await McpServerStore.getById(serverId);
  if (!config?.isBuiltin || !config.builtinId) {
    throw new Error('仅内置 server 支持按需启停');
  }
  setOnDemandBuiltinEnabled(config.builtinId, enabled);
  // info 配置变更：取消旧预热并失效该 server 的已知工具快照
  cancelBuiltinPrewarm();
  invalidateBuiltinToolCatalog(serverId);

  if (!enabled) {
    await unregisterMcpTools(serverId);
    await McpClientRuntime.disconnect(serverId);
    await BuiltinMcpRegistry.remove(config.builtinId);
    resetBuiltinLazyState(serverId);
    return McpClientRuntime.getRuntimeInfo(serverId);
  }

  const server = await BuiltinMcpRegistry.getOrCreate(config.builtinId);
  if (!server) {
    const message = '内置 server 未提供可用的创建工厂';
    markBuiltinServerFailed(serverId, message, config.builtinId);
    throw new Error(message);
  }
  const result = await McpClientRuntime.connectBuiltin(serverId);
  if (result.status !== 'connected') {
    const message = result.error || '内置 server 连接失败';
    markBuiltinServerFailed(serverId, message, config.builtinId);
    throw new Error(message);
  }
  await registerMcpTools(serverId);
  result.toolCount = McpClientRuntime.getTools(serverId).length;
  markBuiltinServerReady(serverId, result.toolCount, config.builtinId);
  return result;
}

// info 通用重试连接(同时支持内置 server 与用户 server)
// info 内置 server 会重建 inMemory transport 并重新连接,用户 server 断开后重连
export async function retryMcpServer(serverId: string): Promise<McpServerRuntimeInfo> {
  const config = await McpServerStore.getById(serverId);
  if (!config) return { serverId, status: 'error', error: '配置不存在' };

  if (config.isBuiltin) {
    // info 内置 server:按需服务重建 inMemory transport + 重新连接 + 注册工具
    const state = await retryBuiltinServerReady(serverId);
    if (state.state !== 'ready') {
      return { serverId, status: 'error', error: state.error || '内置 server 重连失败' };
    }
    const info = McpClientRuntime.getRuntimeInfo(serverId);
    return { ...info, toolCount: state.toolCount ?? info.toolCount };
  }

  // info 用户 server:断开后重连
  await unregisterMcpTools(serverId);
  await McpClientRuntime.disconnect(serverId);
  const result = await McpClientRuntime.connect(serverId);
  if (result.status === 'connected') {
    try {
      await registerMcpTools(serverId);
      result.toolCount = McpClientRuntime.getTools(serverId).length;
    } catch (err) {
      aiLogger.error(`[McpService] server 重连后注册工具失败: ${String(err)}`);
    }
  }
  return result;
}

// info 信任 server（stdio 安全门控确认后调用）
export async function trustMcpServer(serverId: string): Promise<McpServerRuntimeInfo> {
  const result = await McpClientRuntime.trustServer(serverId);
  if (result.status === 'connected') {
    try {
      await registerMcpTools(serverId);
    } catch (err) {
      aiLogger.error(`[McpService] 信任后注册工具失败: ${String(err)}`);
    }
  }
  return result;
}

// info 获取运行时状态
export function getMcpRuntimeInfo(
  serverId: string,
): McpServerRuntimeInfo {
  return McpClientRuntime.getRuntimeInfo(serverId);
}

// info 解析 server 配置（挂载/IDE 临时注册优先，其次持久化配置）
async function resolveServerConfig(serverId: string): Promise<McpServerConfig | null> {
  return McpClientRuntime.resolveServerConfig(serverId);
}

// info 清空 server 已存储的 OAuth 凭据（按 baseUrl 哈希定位存储键）
async function clearMcpOAuthCredentials(config: McpServerConfig): Promise<void> {
  const { ElectronOAuthStorage } = await import('./oauth/storage');
  const { createHash } = await import('node:crypto');
  const serverUrlHash = config.baseUrl
    ? createHash('md5').update(config.baseUrl).digest('hex')
    : config.id;
  await new ElectronOAuthStorage(serverUrlHash).clear();
}

// info 重新授权入参
export interface ReauthorizeMcpServerOptions {
  // info 显式 OAuth scope（优先于服务端广播）
  scope?: string;
}

// info 重新授权：清空旧凭据 → 断开 → 重连（401 时由授权流程拉起浏览器）
export async function reauthorizeMcpServer(
  serverId: string,
  options: ReauthorizeMcpServerOptions = {},
): Promise<McpAuthOperationResult> {
  const config = await resolveServerConfig(serverId);
  if (!config) {
    return { ok: false, status: 'error', error: '配置不存在' };
  }
  if (config.transport !== 'sse' && config.transport !== 'streamableHttp') {
    return { ok: false, status: 'error', error: '仅远程 server 支持 OAuth 授权' };
  }
  // info 显式 scope 优先；会话拥有来源只保留在内存，不回写用户配置
  const scopeDecision = resolveInitialOAuthScope({ explicitScope: options.scope });
  if (scopeDecision.scope) {
    McpClientRuntime.setExplicitOAuthScope(serverId, scopeDecision.scope);
    const persist = shouldPersistOAuthToConfig(McpClientRuntime.getServerOrigin(serverId));
    aiLogger.info(
      `[McpService] ${config.name} OAuth scope 来源=${scopeDecision.source} 写回配置=${persist}`,
    );
  }
  // info 先订阅真实授权地址：地址就绪即回传界面（浏览器未自动打开时仍可复制/本地打开）
  let resolveAuthorizationUrl: ((url: string) => void) | undefined;
  const authorizationUrlReady = new Promise<string>((resolve) => {
    resolveAuthorizationUrl = resolve;
  });
  const unsubscribeAuthUrl = McpClientRuntime.onAuthorizationUrl(serverId, (url) => {
    resolveAuthorizationUrl?.(url);
  });
  try {
    // info 授权流程后台继续等待回调，地址先到则提前返回 pending-auth，避免界面空等 5 分钟
    const flowPromise = runMcpReauthorize({
      clearCredentials: () => clearMcpOAuthCredentials(config),
      disconnect: async () => {
        await unregisterMcpTools(serverId);
        await McpClientRuntime.disconnect(serverId);
      },
      connect: async () => {
        const info = await connectMcpServer(serverId);
        return { status: info.status, error: info.error };
      },
    });
    const outcome = await Promise.race([
      flowPromise.then((result) => ({ kind: 'completed' as const, result })),
      authorizationUrlReady.then((url) => ({ kind: 'url' as const, url })),
    ]);
    if (outcome.kind === 'url') {
      // info 后台流程保留真实副作用（授权完成后自动落 token/注册工具），失败仅静默，状态经事件流回推
      void flowPromise.catch(() => undefined);
      return { ok: false, status: 'pending-auth', authorizationUrl: outcome.url };
    }
    return outcome.result;
  } finally {
    unsubscribeAuthUrl();
  }
}

// info 取消授权：清空凭据并断开连接（不保留可用 token）
export async function unauthorizeMcpServer(
  serverId: string,
): Promise<McpAuthOperationResult> {
  const config = await resolveServerConfig(serverId);
  if (!config) {
    return { ok: false, status: 'error', error: '配置不存在' };
  }
  return runMcpUnauthorize({
    clearCredentials: () => clearMcpOAuthCredentials(config),
    disconnect: async () => {
      await unregisterMcpTools(serverId);
      await McpClientRuntime.disconnect(serverId);
    },
  });
}

// info 列出工具(从运行时缓存读,无实时请求)
export async function listMcpTools(
  serverId: string,
): Promise<import('./types').McpTool[]> {
  return McpClientRuntime.getTools(serverId);
}

// info 列出资源
export async function listMcpResources(
  serverId: string,
): Promise<import('./types').McpResource[]> {
  return McpClientRuntime.listDiscoveredResources(serverId);
}

// info 读取资源
export async function readMcpResource(
  serverId: string,
  uri: string,
): Promise<import('./types').McpResourceContent> {
  return McpClientRuntime.readResource(serverId, uri);
}

// info 列出提示模板
export async function listMcpPrompts(
  serverId: string,
): Promise<import('./types').McpPrompt[]> {
  return McpClientRuntime.listDiscoveredPrompts(serverId);
}

// info 获取提示模板内容
export async function getMcpPrompt(
  input: McpGetPromptInput,
): Promise<import('./types').McpPromptContent> {
  return McpClientRuntime.getPrompt(input);
}

// info 中止工具调用
export async function abortMcpToolCall(callId: string): Promise<void> {
  await McpClientRuntime.abortTool(callId);
}

// info 获取 Server 日志
export async function getMcpServerLogs(
  serverId: string,
): Promise<import('./types').McpServerLogEntry[]> {
  return McpClientRuntime.getServerLogs(serverId);
}

// info MCP 重连定时器
let reconnectTimer: ReturnType<typeof setInterval> | null = null;

// info 工具发布订阅是否已挂载（连接前发布工具，需在 init 时注册一次）
let toolPublishSubscribed = false;

// info 连接前工具发布：运行时发现工具后立即同步 ToolRegistry，先于 connected 状态广播
function subscribeToolPublication(): void {
  if (toolPublishSubscribed) {
    return;
  }
  toolPublishSubscribed = true;
  // info 测试替身可能未实现订阅入口：缺失时保持原有「连接后注册」路径
  McpClientRuntime.onToolListChanged?.((serverId) => {
    void registerMcpTools(serverId).catch((error) => {
      aiLogger.warn(`[McpService] 工具发布失败 ${serverId}: ${String(error)}`);
    });
  });
}

// info 连接所有 autoStart server
// info 失败的重试由 startReconnectLoop 的定时器处理
async function connectAllAutoStart(): Promise<void> {
  const servers = await McpServerStore.getAll();
  const targets = servers.filter((server) => {
    // info 内置 server 走按需懒连接，不参与启动期 autoStart 批量连接
    if (server.isBuiltin || !server.autoStart) {
      return false;
    }
    const info = McpClientRuntime.getRuntimeInfo(server.id);
    return info.status === 'disconnected' || info.status === 'error';
  });
  if (targets.length === 0) {
    return;
  }
  // info 启动窗口与 ACP 客户端共用 mcp.startupTimeoutMs：慢 server 不阻塞启动，
  // info 窗口外仍在途的连接由 MCP manager 继续持有，失败由重连定时器接手
  const windowMs = resolveMcpStartupTimeoutMs(readMcpStartupTimeoutMsSetting());
  const tasks = targets.map((server) =>
    connectMcpServer(server.id).catch((error) => {
      aiLogger.warn(`[McpService] autoStart 连接失败 ${server.name}:`, error);
    }),
  );
  const window = await runMcpStartupWindow({ tasks, timeoutMs: windowMs });
  if (window.timedOut) {
    aiLogger.info(
      `[McpService] 启动窗口 ${windowMs}ms 到期，${window.pending.length} 个 autoStart server 转后台完成`,
    );
  }
}

// info 有界预热:启动时预热 autoStart server 的工具列表
// info 使用 prewarmBatch 批量并发预热(默认并发 3,每 server 超时 3000ms)
// info 超时的 server 在会话启动后异步刷新;失败 server 不阻塞其他 server
async function prewarmActiveServerTools(): Promise<void> {
  const servers = await McpServerStore.getAll();
  const autoStartServers = servers.filter((s) => s.autoStart && !s.isBuiltin);

  if (autoStartServers.length === 0) return;

  const serverIds = autoStartServers.map((s) => s.id);
  await McpClientRuntime.prewarmBatch(serverIds);

  aiLogger.info(`[McpService] 批量预热完成,共 ${autoStartServers.length} 个 autoStart server`);
}

// info 会话启动后异步刷新超时未预热的 server
// info 用于预热超时后的协调:会话启动时调用,对冷缓存的 server 触发非阻塞刷新
export async function schedulePostSessionRefresh(serverIds: string[]): Promise<void> {
  for (const serverId of serverIds) {
    const tools = McpClientRuntime.getTools(serverId);
    // info 缓存为空时触发非阻塞刷新
    if (tools.length === 0) {
      void McpClientRuntime.warmToolsCache(serverId).catch(() => {
        // info 静默处理,等下一轮重连定时器
      });
    }
  }
}

// info 关闭所有连接
export async function shutdownMcpService(): Promise<void> {
  if (reconnectTimer) {
    clearInterval(reconnectTimer);
    reconnectTimer = null;
  }
  // info 先清理按需内置实例（断开 + 释放注册表条目 + 状态归零），再关闭运行时
  await shutdownBuiltinLazyService();
  await McpClientRuntime.shutdown();
}

// info 初始化（应用启动时调用）
// info 1. 连接所有 autoStart=true 的 server
// info 2. 有界预热 MCP 工具缓存(超时 3000ms 后跳过)
// info 3. 启动 10s 定时器自动重连失败的 autoStart server
// info 重连退避（修复机制 B 无退避无上限）：连续失败按 10s×2^n 指数退避、300s 封顶，连接成功清零；
// info crashed（机制 A 重连耗尽）同样接手形成自愈通道
const reconnectFailureCounts = new Map<string, number>();
const reconnectLastAttemptAt = new Map<string, number>();
const RECONNECT_BASE_INTERVAL_MS = 10_000;
const RECONNECT_MAX_INTERVAL_MS = 300_000;

export async function initMcpService(): Promise<void> {
  // info 内置 server 保持按需连接：只安装监听，不在启动期批量建连
  initMcpBuiltinLazyService();
  // info 连接前发布工具：运行时工具发现后即同步注册表，先于 connected 事件
  subscribeToolPublication();

  // info reload 后配置定义同名 server 胜出：丢弃对应挂载并清理运行时
  const configIds = new Set((await McpServerStore.getAll()).map((item) => item.id));
  for (const dropped of McpClientRuntime.reconcileMountedServers(configIds)) {
    await unregisterMcpTools(dropped.serverId).catch(() => undefined);
    await McpClientRuntime.disconnect(dropped.serverId).catch(() => undefined);
    McpClientRuntime.removeRuntimeEntry(dropped.serverId);
  }

  // info 首次连接
  await connectAllAutoStart();

  // info 有界预热:不阻塞启动,超时的 server 在会话启动后异步刷新
  void prewarmActiveServerTools();

  // info 配置与运行时就绪后安排空闲预热内置 server（单飞、可取消、不阻塞启动）
  scheduleBuiltinPrewarm();

  // info 启动动态重连定时器（每 10s 检查，退避间隔控制实际尝试频率）
  if (reconnectTimer) {
    clearInterval(reconnectTimer);
  }
  reconnectTimer = setInterval(async () => {
    try {
      const servers = await McpServerStore.getAll();
      const autoStartServers = servers.filter((s) => s.autoStart);
      const now = Date.now();
      for (const server of autoStartServers) {
        // info 内置 server 跳过重连（inMemory transport 一次性，重连必失败）
        if (server.isBuiltin) {
          continue;
        }
        const info = McpClientRuntime.getRuntimeInfo(server.id);
        if (
          info.status !== 'disconnected' &&
          info.status !== 'error' &&
          info.status !== 'crashed'
        ) {
          // info 已连接/连接中：清零退避计数
          if (info.status === 'connected') {
            reconnectFailureCounts.delete(server.id);
            reconnectLastAttemptAt.delete(server.id);
          }
          continue;
        }
        // info 退避判定：距上次尝试的间隔 = 10s×2^连续失败数（封顶 300s），未到期跳过本轮
        const failures = reconnectFailureCounts.get(server.id) ?? 0;
        const interval = Math.min(
          RECONNECT_BASE_INTERVAL_MS * 2 ** failures,
          RECONNECT_MAX_INTERVAL_MS,
        );
        const lastAttempt = reconnectLastAttemptAt.get(server.id) ?? 0;
        if (now - lastAttempt < interval) {
          continue;
        }
        reconnectLastAttemptAt.set(server.id, now);
        aiLogger.info(`[McpService] 自动重连 ${server.name}...`);
        try {
          const result = await connectMcpServer(server.id);
          if (result.status === 'connected') {
            reconnectFailureCounts.delete(server.id);
            reconnectLastAttemptAt.delete(server.id);
          } else {
            reconnectFailureCounts.set(server.id, failures + 1);
          }
        } catch {
          // 重连失败：递增失败计数进入下一档退避
          reconnectFailureCounts.set(server.id, failures + 1);
        }
      }
    } catch {
      // 读取配置出错不崩溃
    }
  }, 10_000);
}
