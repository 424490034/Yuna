// info MCP 客户端运行时
// info 管理 MCP Client 生命周期：连接、断开、工具发现、健康检查、重连、通知、资源/提示管理

import crypto from 'node:crypto';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  ToolListChangedNotificationSchema,
  ResourceListChangedNotificationSchema,
  PromptListChangedNotificationSchema,
  ResourceUpdatedNotificationSchema,
  CancelledNotificationSchema,
  LoggingMessageNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { Progress } from '@modelcontextprotocol/sdk/types.js';
import { buildSseTransport, buildStreamableHttpTransport, createTransport, getTransportCandidates, isTransportFallbackError, runTransportFallback } from './transport/index';
import { BuiltinMcpRegistry } from './builtins/registry';
import {
  createReconnectStormState,
  recordCrashAndCheck,
  resetReconnectStormState,
} from './reconnectStormGuardCore';
import { computeReconnectDelayMs, isRemoteTransport } from './mcpReconnectLadderCore';
import { isRetryableMcpConnectFailure } from './mcpTransportFailureCore';
import {
  beginMcpConnectAttempt,
  createMcpConnectAttempts,
  endMcpConnectAttempt,
  invalidateMcpConnectAttempt,
  isMcpConnectAttemptCurrent,
  isMcpServerIdle,
} from './mcpConnectLifecycleCore';
import {
  createRouterOutboundUrlResolver,
  prepareOutboundMcpArgs,
  resolveMcpToolCallRetry,
} from './mcpToolBridgeCore';
import { getMcpAuthChallenge } from './mcpAuthRetryCore';
import {
  extractStepUpChallengeFromError,
  extractStepUpChallengeFromResult,
  fetchAdvertisedScopes,
  mergeStepUpScopes,
  type McpStepUpChallenge,
} from './oauth/stepUpChallengeCore';
import { StepUpSingleFlight } from './oauth/stepUpSingleFlightCore';
import { McpOAuthRefreshCoordinator } from './mcpOAuthRefreshCoordinatorCore';
import {
  extractMcpAuthStatus,
  isMcpAuthFailureStatus,
  sanitizeMcpOAuthDiagnostic,
} from './mcpOAuthFailureCore';
import { runMcpOAuthSessionRefresh } from './mcpOAuthSessionCore';
import {
  parseAuthChallengeList,
  parseWwwAuthenticateChallenge,
  resolveProtectedResourceMetadataUrl,
} from './mcpOAuthResourceMetadataCore';
import { resolveMcpStartupTimeoutMs } from './mcpStartupCore';
import { readMcpStartupTimeoutMsSetting } from './mcpStartupSettings';
import type { OAuthAuthResourceHint } from './oauth/types';
import {
  buildMcpReplayBlockedMessage,
  classifyMcpReplayRisk,
  extractToolAnnotations,
  isMcpToolReadonly,
  shouldBlockReplay,
} from './mcpReplayGuardCore';
import {
  isFinalProgressFrame,
  shouldBroadcastProgressFrame,
  MCP_PROGRESS_THROTTLE_MS,
} from './mcpProgressThrottleCore';
import { formatMcpProgressText } from './mcpProgressDisplayCore';
import {
  createMcpToolCallMetrics,
  extractMcpToolResultErrorText,
  recordMcpToolCallFailure,
  recordMcpToolCallSuccess,
  serializeMcpToolMetrics,
  type McpToolCallMetrics,
} from './mcpToolMetricsCore';
import {
  buildMcpToolErrorMessage,
  classifyMcpToolError,
  resolveMcpToolTimeoutMs,
} from './mcpTimeoutCore';
import {
  computeToolsCacheHash,
  parseToolsCachePayload,
  serializeToolsCachePayload,
  type ToolsCacheConfigInput,
} from './toolDefsCacheCore';
import {
  createMcpMountStore,
  type McpMountedServer,
  type McpMountResult,
  type McpServerOrigin,
} from './mcpMountStoreCore';
import {
  resolveInitialOAuthScope,
  shouldPersistOAuthToConfig,
} from './mcpOAuthScopeCore';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { getRegisteredWorkspaceMcpConfig } from './workspaceEffectiveMcp';
import { resolvePromptArguments } from './promptArgumentsCore';
import { createMcpToolRefreshBarrier } from './mcpToolRefreshBarrier';
import { mcpServerLogBuffer } from './ServerLogBuffer';
import { aiLogger } from '../../logger';
import { IpcMainKey } from '../../../consts';
import {
  filterEnabledTools,
  isMcpToolDisabledBySource,
  type McpPolicyTool,
} from './mcpSourcePolicy';
import type {
  McpServerConfig,
  McpServerRuntimeState,
  McpServerRuntimeInfo,
  McpStatusEvent,
  McpTool,
  McpToolAnnotations,
  McpToolProgressPayload,
  McpCallToolResponse,
  McpResource,
  McpResourceContent,
  McpPrompt,
  McpPromptContent,
  McpServerLogEntry,
} from './types';

// info 进度节流记账条目（每工具调用独立窗口）
interface McpProgressThrottleEntry {
  // info 最近一次实际广播时间戳
  lastSentAt: number;
  // info 窗口内待发帧（末帧或调用结束冲刷时补发）
  pending: McpToolProgressPayload | null;
}

// info 托管的 server 实例
interface ManagedServer {
  config: McpServerConfig;
  client: Client | null;
  status: McpServerRuntimeState;
  reconnectAttempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  healthCheckTimer: ReturnType<typeof setInterval> | null;
  tools: McpTool[];
  resources: McpResource[];
  prompts: McpPrompt[];
  lastError: string | null;
  version: string | null;
  // info server 自述指令（initialize 返回；供系统稳定段注入）
  instructions: string | null;
  // info 工具调用指标（成功/失败计数、最近/平均耗时、最近脱敏错误）
  toolMetrics: McpToolCallMetrics;
  // info 提示列表拉取失败后的负缓存截止时间（期内不再按需重拉）
  promptsFetchFailedUntil?: number;
  // info 重试退避:空工具列表 5 分钟退避,失败连接 30 秒退避
  emptyToolsRetryUntil?: number;
  failedToolsRetryUntil?: number;
  // info 重连风暴防护状态（滑动窗口失联计数，成功重连不清零）
  stormState: ReturnType<typeof createReconnectStormState>;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const HEALTH_CHECK_INTERVAL = 60_000;

// info 重试退避时间常量
const EMPTY_TOOLS_RETRY_MS = 5 * 60 * 1000; // info 空工具列表 5 分钟退避
const FAILED_TOOLS_RETRY_MS = 30 * 1000; // info 失败连接 30 秒退避

// info 提示列表拉取失败的负缓存时长（避免每轮 getPrompt 重复拉取）
const PROMPTS_NEGATIVE_CACHE_TTL_MS = 30 * 1000;

// info 长时运行 server 最大总超时（10 分钟）
const MAX_TOTAL_TIMEOUT_LONG_RUNNING = 10 * 60 * 1000;

/** 空 object schema 兜底（server 返回残缺 schema 时的标准替换形状） */
const EMPTY_OBJECT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
  required: [],
};

/** MCP inputSchema 规范化兜底：undefined 与非对象真值（字符串/布尔等）统一替换为空 object schema */
function normalizeMcpInputSchema(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : EMPTY_OBJECT_SCHEMA;
}

// info 获取提示模板入参（参数超过 3 个统一对象入参）
export interface McpGetPromptInput {
  // info server ID
  serverId: string;
  // info 提示模板名
  name: string;
  // info 显式具名参数（优先）
  args?: Record<string, string>;
  // info 用户键入的位置/具名 token（按模板声明顺序映射）
  tokens?: readonly string[];
}

// info 403 insufficient_scope 重授权单飞（同一 server 并发只触发一次浏览器授权）
const mcpStepUpSingleFlight = new StepUpSingleFlight();

class McpClientRuntimeClass {
  private servers = new Map<string, ManagedServer>();
  // info MCP OAuth 共享刷新协调器（同一 server 并发 401 只刷新一次，取消可观察）
  private oauthRefreshCoordinator = new McpOAuthRefreshCoordinator();
  // info 防止并发重复连接
  private pendingConnects = new Map<string, Promise<McpServerRuntimeInfo>>();
  // info 连接尝试令牌追踪：断开/新连接使旧尝试失效，迟到失败不再覆盖状态
  private connectAttempts = createMcpConnectAttempts();
  // info IDE 专属临时 server 配置（内存注册，不写 SQLite，id 强制 ide. 前缀）
  private ephemeralConfigs = new Map<string, McpServerConfig>();
  // info 运行时挂载登记表（内存，跨 reload 保留；同名配置胜出）
  private mountedServers = createMcpMountStore();
  // info 挂载/显式授权的 OAuth scope（会话拥有来源不写回用户配置）
  private explicitOAuthScopes = new Map<string, string>();
  // info 授权地址订阅者（按 serverId 分桶；真实 OAuth 流程产出地址时通知授权治理 RPC）
  private authUrlListeners = new Map<string, Set<(url: string) => void>>();
  // info 活跃的工具调用 (callId → AbortController)
  private activeToolCalls = new Map<string, AbortController>();

  // info 进度广播节流记账（serverId:callId → 窗口状态；调用结束冲刷并清理）
  private progressThrottleStates = new Map<string, McpProgressThrottleEntry>();

  // info 工具列表刷新屏障：调用收尾前等待通知触发的在途刷新，避免新增工具被误判为全局增量
  private toolRefreshBarrier = createMcpToolRefreshBarrier();

  // info 工具列表变更回调（由 McpService 注册，通知 ToolRegistry 同步）
  private onToolListChangedCallback: ((serverId: string) => void) | null = null;

  // info 多监听器支持（SDK 桥接等订阅者）
  private toolListChangedListeners: Array<(serverId: string) => void> = [];

  // info 工具缓存内容变更监听器（与 toolListChanged 不同:缓存写入完成后触发,消费者只读不写）
  private toolsCacheUpdatedListeners: Array<(serverId: string) => void> = [];

  // info 连接状态变更监听器（IPC 广播消费方；状态收敛到 setStatus 后统一触发）
  private statusChangedListeners: Array<(event: McpStatusEvent) => void> = [];

  // info 预热去重:同一 server 的并发预热只执行一次
  private warmRefreshInFlight = new Map<string, Promise<void>>();

  // info 注册工具列表变更回调（单监听器，向后兼容）
  setOnToolListChanged(callback: (serverId: string) => void): void {
    this.onToolListChangedCallback = callback;
  }

  // info 订阅工具列表变更事件（多监听器）
  onToolListChanged(listener: (serverId: string) => void): () => void {
    this.toolListChangedListeners.push(listener);
    // info 返回取消订阅函数
    return () => {
      const index = this.toolListChangedListeners.indexOf(listener);
      if (index !== -1) {
        this.toolListChangedListeners.splice(index, 1);
      }
    };
  }

  // info 触发工具列表变更通知
  private notifyToolListChanged(serverId: string): void {
    // info 通知单监听器（向后兼容）
    this.onToolListChangedCallback?.(serverId);
    // info 通知多监听器
    for (const listener of this.toolListChangedListeners) {
      try {
        listener(serverId);
      } catch (error) {
        aiLogger.error('[McpClientRuntime] 工具列表变更监听器异常', {
          serverId,
          error: String(error),
        });
      }
    }
  }

  // info 订阅工具缓存内容变更事件
  // info 与 onToolListChanged 的区别:此事件在缓存写入完成后触发,消费者只读不写,避免循环
  onToolsCacheUpdated(listener: (serverId: string) => void): () => void {
    this.toolsCacheUpdatedListeners.push(listener);
    // info 返回取消订阅函数
    return () => {
      const index = this.toolsCacheUpdatedListeners.indexOf(listener);
      if (index !== -1) {
        this.toolsCacheUpdatedListeners.splice(index, 1);
      }
    };
  }

  // info 触发工具缓存内容变更通知
  private notifyToolsCacheUpdated(serverId: string): void {
    for (const listener of this.toolsCacheUpdatedListeners) {
      try {
        listener(serverId);
      } catch (error) {
        aiLogger.error('[McpClientRuntime] 缓存变更监听器异常', {
          serverId,
          error: String(error),
        });
      }
    }
  }

  // info 订阅连接状态变更事件（IPC 广播等消费方用）
  // info 返回取消订阅函数
  onStatusChanged(listener: (event: McpStatusEvent) => void): () => void {
    this.statusChangedListeners.push(listener);
    // info 返回取消订阅函数
    return () => {
      const index = this.statusChangedListeners.indexOf(listener);
      if (index !== -1) {
        this.statusChangedListeners.splice(index, 1);
      }
    };
  }

  // info 触发连接状态变更通知（单个监听器异常不影响其余订阅者）
  private notifyStatusChanged(event: McpStatusEvent): void {
    for (const listener of this.statusChangedListeners) {
      try {
        listener(event);
      } catch (error) {
        aiLogger.error('[McpClientRuntime] 状态变更监听器异常', {
          serverId: event.serverId,
          error: String(error),
        });
      }
    }
  }

  // info 订阅指定 server 的授权地址（真实 OAuth 流程产出时回调）；返回取消订阅函数
  onAuthorizationUrl(serverId: string, listener: (url: string) => void): () => void {
    const listeners = this.authUrlListeners.get(serverId) ?? new Set<(url: string) => void>();
    listeners.add(listener);
    this.authUrlListeners.set(serverId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.authUrlListeners.delete(serverId);
      }
    };
  }

  // info 触发授权地址通知（单监听器异常不影响其余订阅者）
  private notifyAuthorizationUrl(serverId: string, url: string): void {
    const listeners = this.authUrlListeners.get(serverId);
    if (!listeners) {
      return;
    }
    for (const listener of listeners) {
      try {
        listener(url);
      } catch (error) {
        aiLogger.error('[McpClientRuntime] 授权地址监听器异常', {
          serverId,
          error: String(error),
        });
      }
    }
  }

  // info 状态赋值统一出口：收敛 managed.status 写入并在状态实际变化时推送事件
  // info 消费方据 {serverId,state,toolCount,error} 实时更新 UI，避免轮询
  private setStatus(managed: ManagedServer, next: McpServerRuntimeState): void {
    const prev = managed.status;
    managed.status = next;
    // info 同态重复赋值不重复推送（重连梯子可能短时间多次置 reconnecting）
    if (prev === next) {
      return;
    }
    // info 指标可选：无调用数据时不携带，保持旧字段兼容
    const metrics = serializeMcpToolMetrics(managed.toolMetrics);
    this.notifyStatusChanged({
      serverId: managed.config.id,
      state: next,
      toolCount: managed.tools.length,
      // info error 可选：仅在存在错误时携带（connected/disconnected 等无错态不带 error 字段）
      ...(managed.lastError ? { error: managed.lastError } : {}),
      ...(metrics ? { toolMetrics: metrics } : {}),
    });
  }

  // info 工具调用指标变更推送（状态不变也推送，供 SSE 实时刷新延迟/错误展示）
  private notifyToolMetricsChanged(managed: ManagedServer): void {
    // info 无调用数据时不推送，避免干扰旧消费方
    const metrics = serializeMcpToolMetrics(managed.toolMetrics);
    if (!metrics) {
      return;
    }
    this.notifyStatusChanged({
      serverId: managed.config.id,
      state: managed.status,
      toolCount: managed.tools.length,
      ...(managed.lastError ? { error: managed.lastError } : {}),
      toolMetrics: metrics,
    });
  }

  // info 统一的工具缓存写入入口
  // info 更新 managed.tools 并在内容变更时触发 onToolsCacheUpdated 事件
  // info 变更检测使用 JSON 序列化比较,顺序敏感但可接受(同一上游源顺序稳定)
  // info 空工具列表时设置 5 分钟退避,非空工具列表时清除退避
  writeToolsCache(serverId: string, tools: McpTool[]): void {
    const managed = this.servers.get(serverId);
    if (!managed) return;

    const previous = managed.tools;
    managed.tools = tools;

    // info 空工具列表:设置退避时间
    if (tools.length === 0) {
      managed.emptyToolsRetryUntil = Date.now() + EMPTY_TOOLS_RETRY_MS;
    } else {
      // info 非空工具列表:清除退避
      managed.emptyToolsRetryUntil = undefined;
      managed.failedToolsRetryUntil = undefined;
    }

    // info 变更检测:内容不同时才触发事件,避免无意义的重复通知
    const previousJson = JSON.stringify(previous ?? []);
    const currentJson = JSON.stringify(tools ?? []);
    if (previousJson !== currentJson) {
      this.notifyToolsCacheUpdated(serverId);
    }
  }

  // info 计算连接相关配置 hash（工具缓存失效校验键）
  private computeServerConfigHash(config: McpServerConfig): string {
    const input: ToolsCacheConfigInput = {
      transport: config.transport,
      command: config.command,
      args: config.args,
      env: config.env,
      baseUrl: config.baseUrl,
      headers: config.headers,
      builtinId: config.builtinId,
    };
    return computeToolsCacheHash(input);
  }

  // info 持久化工具定义（ide. 临时 server 与空列表跳过；失败不阻塞主流程）
  private async persistToolsCache(serverId: string, config: McpServerConfig, tools: McpTool[]): Promise<void> {
    if (serverId.startsWith('ide.') || tools.length === 0) return;
    try {
      const raw = serializeToolsCachePayload(tools, this.computeServerConfigHash(config), Date.now());
      if (raw) {
        await McpServerStore.saveToolsCacheRaw(serverId, raw);
      }
    } catch (err) {
      aiLogger.warn(`[McpClientRuntime] 工具缓存落库失败 ${serverId}`, { error: String(err) });
    }
  }

  // info 重启水合：从持久层读工具定义立即可见（配置 hash 不符或超 TTL 视为无缓存，由预热重新发现）
  private async hydrateToolsCache(serverId: string): Promise<void> {
    if (serverId.startsWith('ide.')) return;
    const managed = this.servers.get(serverId);
    if (!managed || managed.tools.length > 0) return;
    try {
      const raw = await McpServerStore.getToolsCacheRaw(serverId);
      if (!raw) return;
      const tools = parseToolsCachePayload(raw, this.computeServerConfigHash(managed.config), Date.now());
      if (tools && tools.length > 0) {
        this.writeToolsCache(serverId, tools as McpTool[]);
        aiLogger.info(`[McpClientRuntime] ${managed.config.name} 从持久缓存水合 ${tools.length} 个工具定义`);
      }
    } catch (err) {
      aiLogger.warn(`[McpClientRuntime] 工具缓存水合失败 ${serverId}`, { error: String(err) });
    }
  }

  // info 从缓存读取工具列表(无实时请求)
  // info 冷缓存(未连接或无数据)时触发非阻塞预热,下次读取即可获得数据
  // info 返回前过滤被源级策略禁用的工具,保证不可见工具不暴露给调用方
  listToolsFromCache(serverId: string): McpTool[] {
    const managed = this.servers.get(serverId);
    if (!managed) return [];
    // info 缓存为空且未在预热中时,触发非阻塞预热
    if (managed.tools.length === 0 && !this.warmRefreshInFlight.has(serverId)) {
      void this.warmToolsCache(serverId);
    }
    // info 源级策略过滤:移除被 disabledTools 规则匹配的工具
    return filterEnabledTools(
      {
        name: managed.config.name,
        disabledTools: managed.config.disabledTools,
        disabledAutoApproveTools: managed.config.disabledAutoApproveTools,
      },
      managed.tools,
    );
  }

  // info 有界预热:连接 server 并获取工具列表
  // info 超时后跳过,避免阻塞启动;会话启动后可再次调用异步刷新
  // info 同一 server 的并发预热只执行一次(去重)
  // info 退避期内跳过连接,避免重复失败请求
  async warmToolsCache(serverId: string, timeoutMs?: number): Promise<void> {
    const resolvedTimeoutMs =
      typeof timeoutMs === 'number'
        ? timeoutMs
        : resolveMcpStartupTimeoutMs(readMcpStartupTimeoutMsSetting());
    // info 已有缓存数据时直接返回
    const managed = this.servers.get(serverId);
    if (managed && managed.tools.length > 0) return;

    // info 退避检查:空工具退避或失败退避期内跳过
    if (managed) {
      const now = Date.now();
      if (managed.emptyToolsRetryUntil && now < managed.emptyToolsRetryUntil) {
        return;
      }
      if (managed.failedToolsRetryUntil && now < managed.failedToolsRetryUntil) {
        return;
      }
    }

    // info 去重:同一 server 的并发预热复用同一个 Promise
    const existing = this.warmRefreshInFlight.get(serverId);
    if (existing) return existing;

    const promise = this.doWarmToolsCache(serverId, resolvedTimeoutMs)
      .catch((error) => {
        aiLogger.warn(`[McpClientRuntime] 预热 ${serverId} 失败`, { error: String(error) });
        // info 连接失败时设置失败退避
        const managed = this.servers.get(serverId);
        if (managed && managed.tools.length === 0) {
          managed.failedToolsRetryUntil = Date.now() + FAILED_TOOLS_RETRY_MS;
        }
      })
      .finally(() => {
        this.warmRefreshInFlight.delete(serverId);
      });

    this.warmRefreshInFlight.set(serverId, promise);
    return promise;
  }

  // info 预热建连：内置 server 需先按需创建 inMemory 实例，再走一次性 transport 建连
  private async connectForWarmup(serverId: string): Promise<McpServerRuntimeInfo> {
    const config = await this.resolveServerConfig(serverId);
    if (config?.isBuiltin && config.builtinId) {
      if (!BuiltinMcpRegistry.has(config.builtinId)) {
        const created = await BuiltinMcpRegistry.getOrCreate(config.builtinId);
        if (!created) {
          throw new Error(`内置 server 无可用创建工厂: ${config.name}`);
        }
      }
      return this.connectBuiltin(serverId);
    }
    return this.connect(serverId);
  }

  // info 预热实现:带超时的连接 + 工具发现
  // info 超时后连接仍在途时，迟到连接落定后立即关闭，避免窗口外遗留连接/子进程
  private async doWarmToolsCache(serverId: string, timeoutMs: number): Promise<void> {
    let timedOut = false;
    let timerHandle: ReturnType<typeof setTimeout> | null = null;
    const timer = new Promise<never>((_, reject) => {
      timerHandle = setTimeout(() => {
        timedOut = true;
        reject(new Error(`预热超时 ${timeoutMs}ms`));
      }, timeoutMs);
      timerHandle.unref?.();
    });
    const connectPromise = this.connectForWarmup(serverId);
    try {
      await Promise.race([connectPromise, timer]);
    } catch {
      // info 超时或连接失败,静默处理,会话启动后可再次刷新
      if (timedOut) {
        void connectPromise
          .then(() => this.disconnect(serverId))
          .catch(() => {
            // info 迟到连接本身失败：无需再关闭
          });
      }
    } finally {
      if (timerHandle) clearTimeout(timerHandle);
    }
  }

  // info 批量并发预热:对多个 server 进行并发受控的预热
  // info 使用 batch slice + Promise.allSettled 模式,每批最多并发 concurrency 个
  // info 失败 server 不阻塞其他 server,已缓存 server 由 warmToolsCache 自动跳过
  async prewarmBatch(serverIds: string[], concurrency = 3, timeoutMs?: number): Promise<void> {
    const resolvedTimeoutMs =
      typeof timeoutMs === 'number'
        ? timeoutMs
        : resolveMcpStartupTimeoutMs(readMcpStartupTimeoutMsSetting());
    // info 窗口为 0 时等待全部连接落定；否则每批按窗口并行等待
    for (let i = 0; i < serverIds.length; i += concurrency) {
      const batch = serverIds.slice(i, i + concurrency);
      await Promise.allSettled(
        batch.map((serverId) => this.warmToolsCache(serverId, resolvedTimeoutMs)),
      );
    }
  }

  // info 等待 server 就绪:供工具调用前使用,避免"缓存工具可见但一调用就失败"
  // info 未连接时先触发按需连接,连接中则轮询状态,超时或失败抛可读错误
  // info @param serverId server id
  // info @param timeoutMs 等待上限(毫秒)
  async waitForReady(serverId: string, timeoutMs = 30000): Promise<McpServerRuntimeInfo> {
    const deadline = Date.now() + timeoutMs;
    // info 冷启动:未连接则先触发一次按需连接(去重与失败退避由 warmToolsCache 负责)
    if (this.getRuntimeInfo(serverId).status !== 'connected') {
      await this.warmToolsCache(serverId, timeoutMs).catch(() => {
        // info 失败原因已由运行时打点,此处交由状态判定抛出
      });
    }
    // info 轮询至就绪/失败/超时
    for (;;) {
      const info = this.getRuntimeInfo(serverId);
      if (info.status === 'connected') {
        return info;
      }
      if (info.status !== 'connecting') {
        throw new Error(
          `MCP server 连接失败(${info.status}${info.error ? `: ${info.error}` : ''})`,
        );
      }
      if (Date.now() >= deadline) {
        throw new Error(`MCP server 连接超时(${timeoutMs}ms)`);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  getRuntimeInfo(serverId: string): McpServerRuntimeInfo {
    const managed = this.servers.get(serverId);
    if (!managed) return { serverId, status: 'disconnected' };
    // info 指标可选：无调用数据时不携带，保持旧字段兼容
    const metrics = serializeMcpToolMetrics(managed.toolMetrics);
    return {
      serverId,
      status: managed.status,
      toolCount: managed.tools.length,
      error: managed.lastError || undefined,
      version: managed.version || undefined,
      tools: managed.tools,
      ...(metrics ? { toolMetrics: metrics } : {}),
    };
  }

  getAllRuntimeInfos(): Record<string, McpServerRuntimeInfo> {
    const result: Record<string, McpServerRuntimeInfo> = {};
    for (const [serverId] of this.servers) {
      result[serverId] = this.getRuntimeInfo(serverId);
    }
    return result;
  }

  /**
   * 收集已连接 server 的自述指令（按名称排序，供提示词稳定段注入）。
   * @returns serverName → instructions 映射；无可用条目返回空 Map
   */
  getServerInstructions(): Map<string, string> {
    const entries: Array<[string, string]> = [];
    for (const managed of this.servers.values()) {
      if (managed.status !== 'connected') continue;
      if (managed.config.instructions === false) continue;
      if (!managed.instructions) continue;
      entries.push([managed.config.name, managed.instructions]);
    }
    entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return new Map(entries);
  }

  // info 注册 IDE 专属临时 server（内存注册不落库；id 强制 ide. 前缀；保存即视为已信任）
  registerEphemeralServer(config: McpServerConfig): void {
    if (!config.id.startsWith('ide.')) {
      throw new Error('IDE 专属 server id 必须以 "ide." 前缀开头');
    }
    this.ephemeralConfigs.set(config.id, { ...config, isTrusted: true, isBuiltin: false });
  }

  // info 注销 IDE 专属临时 server（断开连接并清理托管实例与工具缓存）
  async removeEphemeralServer(serverId: string): Promise<void> {
    if (!this.ephemeralConfigs.has(serverId)) return;
    this.ephemeralConfigs.delete(serverId);
    await this.disconnect(serverId);
    this.servers.delete(serverId);
  }

  // info 查询临时 server 配置是否存在
  hasEphemeralServer(serverId: string): boolean {
    return this.ephemeralConfigs.has(serverId);
  }

  // info 读取临时 server 配置（McpToolAdapter 注册/注销工具时解析配置用）
  getEphemeralConfig(serverId: string): McpServerConfig | undefined {
    return this.ephemeralConfigs.get(serverId);
  }

  // info 挂载 runtime server（已有配置 id 胜出；replace 覆盖同名挂载）
  mountServer(
    config: McpServerConfig,
    options: { existingConfigIds: ReadonlySet<string>; replace?: boolean; oauthScope?: string },
  ): McpMountResult {
    const result = this.mountedServers.mount(
      { config, ...(options.replace ? { replace: true } : {}) },
      options.existingConfigIds,
    );
    if (result.ok && options.oauthScope?.trim()) {
      this.explicitOAuthScopes.set(config.id, options.oauthScope.trim());
    }
    return result;
  }

  // info 卸载挂载 runtime server（仅移出登记表，连接清理由服务层完成）
  unmountServer(serverId: string): McpMountedServer | undefined {
    const record = this.mountedServers.get(serverId);
    if (!record) return undefined;
    this.mountedServers.unmount(serverId);
    this.explicitOAuthScopes.delete(serverId);
    return record;
  }

  // info 读取挂载配置
  getMountedConfig(serverId: string): McpServerConfig | undefined {
    return this.mountedServers.get(serverId)?.config;
  }

  // info 列出挂载记录
  listMountedServers(): McpMountedServer[] {
    return this.mountedServers.list();
  }

  // info 判断是否挂载来源
  hasMountedServer(serverId: string): boolean {
    return this.mountedServers.get(serverId) !== undefined;
  }

  // info reload 后丢弃与配置同名的挂载（配置胜出）
  reconcileMountedServers(existingConfigIds: ReadonlySet<string>): McpMountedServer[] {
    return this.mountedServers.reconcile(existingConfigIds);
  }

  // info 记录显式 OAuth scope（会话拥有来源只保留在内存）
  setExplicitOAuthScope(serverId: string, scope: string): void {
    const trimmed = scope.trim();
    if (trimmed) this.explicitOAuthScopes.set(serverId, trimmed);
    else this.explicitOAuthScopes.delete(serverId);
  }

  // info 读取显式 OAuth scope
  getExplicitOAuthScope(serverId: string): string | undefined {
    return this.explicitOAuthScopes.get(serverId);
  }

  // info 解析 server 来源（挂载 > IDE 临时 > 持久配置）
  getServerOrigin(serverId: string): McpServerOrigin {
    if (this.mountedServers.get(serverId)) return 'mounted';
    if (this.ephemeralConfigs.has(serverId)) return 'ephemeral';
    return 'config';
  }

  // info 统一配置解析：挂载优先，其次 IDE 临时，再工作区/插件登记，最后持久配置
  async resolveServerConfig(serverId: string): Promise<McpServerConfig | null> {
    return (
      this.mountedServers.get(serverId)?.config ??
      this.ephemeralConfigs.get(serverId) ??
      getRegisteredWorkspaceMcpConfig(serverId) ??
      (await McpServerStore.getById(serverId))
    );
  }

  async connect(serverId: string): Promise<McpServerRuntimeInfo> {
    // info 并发去重
    const pending = this.pendingConnects.get(serverId);
    if (pending) return pending;

    const attempt = beginMcpConnectAttempt(this.connectAttempts, serverId);
    const promise = this._connect(serverId, false, attempt);
    this.pendingConnects.set(serverId, promise);
    try {
      return await promise;
    } finally {
      this.pendingConnects.delete(serverId);
      endMcpConnectAttempt(this.connectAttempts, serverId, attempt);
    }
  }

  // info 启动期专用:连接内置 server
  // info 内置 server 的 inMemory transport 是一次性消费的,不可断开/重连,因此跳过健康检查
  async connectBuiltin(serverId: string): Promise<McpServerRuntimeInfo> {
    const pending = this.pendingConnects.get(serverId);
    if (pending) return pending;

    const attempt = beginMcpConnectAttempt(this.connectAttempts, serverId);
    const promise = this._connect(serverId, true, attempt);
    this.pendingConnects.set(serverId, promise);
    try {
      return await promise;
    } finally {
      this.pendingConnects.delete(serverId);
      endMcpConnectAttempt(this.connectAttempts, serverId, attempt);
    }
  }

  private async _connect(
    serverId: string,
    skipHealthCheck: boolean,
    attempt: symbol,
  ): Promise<McpServerRuntimeInfo> {
    // info 配置解析:挂载/IDE 临时 server 优先(内存),其余回落 SQLite store
    const config = await this.resolveServerConfig(serverId);
    if (!config) {
      // info 配置已消失：若本次尝试仍是当前占用则把状态收敛为 disconnected，避免连接横幅悬挂
      const stale = this.servers.get(serverId);
      if (stale) {
        // info 配置消失：先释放本次尝试占用，再按空闲口径收敛状态
        invalidateMcpConnectAttempt(this.connectAttempts, serverId);
        this.settleDisconnectedIfIdle(stale, serverId);
      }
      return { serverId, status: 'error', error: '配置不存在' };
    }

    let managed = this.servers.get(serverId);
    if (!managed) {
      managed = {
        config: config as unknown as McpServerConfig,
        client: null,
        status: 'disconnected',
        reconnectAttempts: 0,
        reconnectTimer: null,
        healthCheckTimer: null,
        tools: [],
        resources: [],
        prompts: [],
        lastError: null,
        version: null,
        instructions: null,
        toolMetrics: createMcpToolCallMetrics(),
        stormState: createReconnectStormState(),
      };
      this.servers.set(serverId, managed);
    } else {
      managed.config = config as unknown as McpServerConfig;
    }

    // info 重启水合：内存无工具定义时读持久缓存（配置 hash 校验），连接完成前列表即可见
    await this.hydrateToolsCache(serverId);

    // info 内置 server(inMemory transport 一次性)若已有 client 视为已连接,不重连
    // info 普通 server 已有 client 时先断开重连
    if (managed.client) {
      if (config.isBuiltin) {
        return {
          serverId: config.id,
          status: managed.status,
          toolCount: managed.tools.length,
          version: managed.version || undefined,
          tools: managed.tools,
        };
      }
      await this.disconnect(serverId, false);
    }

    // info Server 信任机制：stdio server 未信任时不启动子进程
    if (config.transport === 'stdio' && !config.isTrusted && !config.isBuiltin) {
      managed.lastError = '等待用户确认信任';
      this.setStatus(managed, 'pending-trust');
      return {
        serverId: config.id,
        status: 'pending-trust',
        error: '等待用户确认信任',
      };
    }

    return this.doConnect(managed, skipHealthCheck, attempt);
  }

  // info 连接尝试是否仍归本次调用所有（断开或重连会推进令牌）
  private isConnectAttemptCurrent(serverId: string, attempt: symbol): boolean {
    return isMcpConnectAttemptCurrent(this.connectAttempts, serverId, attempt);
  }

  // info server 空闲判定：没有进行中的连接尝试占用
  private isServerIdle(serverId: string): boolean {
    return isMcpServerIdle(this.connectAttempts, serverId);
  }

  // info 仅在空闲时把状态收敛为 disconnected，避免覆盖新连接尝试
  private settleDisconnectedIfIdle(managed: ManagedServer, serverId: string): void {
    if (!this.isServerIdle(serverId)) {
      return;
    }
    managed.lastError = null;
    this.setStatus(managed, 'disconnected');
  }

  // info OAuth 授权流程:启动回调→创建带 authProvider 的 transport→SDK 自动弹浏览器→finishAuth→重建
  // info 仅在 SSE/StreamableHttp 传输且收到 UnauthorizedError 时调用
  private async handleOAuthFlow(
    serverId: string,
    _client: Client,
    transport: SSEClientTransport | StreamableHTTPClientTransport,
    managed: ManagedServer,
  ): Promise<void> {
    // info 配置解析:挂载/IDE 临时 server 优先(内存)，与 _connect 同语义
    // info （临时/挂载 server 不落库，只读 SQLite store 会让其触发 OAuth 时必抛"OAuth 获取配置失败"）
    const config = await this.resolveServerConfig(serverId);
    if (!config) throw new Error('OAuth 获取配置失败');

    // info 1. 启动本地回调服务器
    const events = new EventEmitter();
    const { OAuthCallbackServer } = await import('./oauth/callback');
    const callbackServer = new OAuthCallbackServer({
      port: 0,
      path: '/oauth/callback',
      events,
    });
    await callbackServer.start();
    const callbackUrl = callbackServer.getCallbackUrl();
    aiLogger.info(`[McpRuntime] ${config.name} OAuth 回调已启动: ${callbackUrl}`);

    try {
      // info 2. 创建 OAuthClientProvider 指向回调服务器
      // info 显式 oauth.scope 优先；会话拥有来源（mount/ephemeral）不写回用户配置
      const origin = this.getServerOrigin(serverId);
      const scopeDecision = resolveInitialOAuthScope({
        explicitScope: this.explicitOAuthScopes.get(serverId),
      });
      const persistScope = shouldPersistOAuthToConfig(origin);
      const { McpOAuthClientProvider } = await import('./oauth/provider');
      const provider = new McpOAuthClientProvider({
        serverUrlHash: config.baseUrl ? crypto.createHash('md5').update(config.baseUrl).digest('hex') : config.id,
        callbackUrl,
        ...(scopeDecision.scope ? { scopes: scopeDecision.scope } : {}),
        // info 真实授权地址回传授权治理 RPC：授权块展示/复制用，禁止界面自造
        onAuthorizationUrl: (url) => this.notifyAuthorizationUrl(serverId, url),
      });
      if (persistScope && scopeDecision.scope && scopeDecision.source === 'explicit') {
        aiLogger.info(
          `[McpRuntime] ${config.name} 使用显式 OAuth scope（可写回配置）: ${scopeDecision.scope}`,
        );
      }
      // info state 防伪：SDK 经 provider.state() 把 state 携带到授权 URL，回调侧据此强校验（防 CSRF）
      callbackServer.setExpectedStateProvider(() => provider.getAuthorizationState());

      // info 3. 重新创建 transport(附上 authProvider,SDK 自动处理浏览器打开+token 管理)
      const authTransport = config.transport === 'sse'
        ? await buildSseTransport(config as unknown as McpServerConfig, provider)
        : await buildStreamableHttpTransport(config as unknown as McpServerConfig, provider);
      const authFinishable = authTransport as SSEClientTransport | StreamableHTTPClientTransport;

      // info 4. 带 authProvider 的 transport 尝试连接
      // info    SDK 会在检测到 401 时自动调用 provider.redirectToAuthorization → 打开浏览器 → 抛 UnauthorizedError
      const authClient = new Client(
        { name: 'yuna-platform', version: '1.0.0' },
        { capabilities: {} },
      );
      this.setupNotificationHandlers(authClient, config.id);
      try {
        await authClient.connect(authTransport);
        // info 意外成功(缓存 token 有效,直接可用)
        managed.client = authClient;
        return;
      } catch (authErr) {
        // info 仅 UnauthorizedError 属预期（SDK 打开浏览器后抛出）：进入等待浏览器授权
        const isUnauthorized = authErr instanceof Error &&
          (authErr.name === 'UnauthorizedError' || authErr.message.includes('Unauthorized'));
        if (!isUnauthorized) {
          // info 非授权错误（DNS/网络/openExternal 失败）直接上抛：吞掉会空等 5 分钟且真实错误被超时掩盖
          await authFinishable.close().catch(() => {});
          throw authErr;
        }
        aiLogger.info(`[McpRuntime] ${config.name} 等待浏览器授权...`);
      }

      // info 5. 等待用户授权 + 回调
      const code = await callbackServer.waitForAuthCode(300_000);

      // info 6. 完成 PKCE 交换(transport 用 provider 读写 codeVerifier/tokens)
      await authFinishable.finishAuth(code);

      // info 7. 创建最终 transport + Client 重建连接(此时 token 已通过 provider 持久化)
      // info 最终 transport 必须携带 authProvider：无 provider 不会附加 Authorization 头，首轮必 401（靠重连自愈）
      const finalTransport = config.transport === 'sse'
        ? await buildSseTransport(config as unknown as McpServerConfig, provider)
        : await buildStreamableHttpTransport(config as unknown as McpServerConfig, provider);
      const finalClient = new Client(
        { name: 'yuna-platform', version: '1.0.0' },
        { capabilities: {} },
      );
      this.setupNotificationHandlers(finalClient, config.id);
      await finalClient.connect(finalTransport);
      managed.client = finalClient;
      aiLogger.info(`[McpRuntime] ${config.name} OAuth 重连成功`);
    } finally {
      await callbackServer.close();
    }
  }

  async disconnect(serverId: string, invalidateAttempt = true): Promise<void> {
    const managed = this.servers.get(serverId);
    if (!managed) return;

    // info 主动断开使进行中的连接尝试失效；内部重连前的清理保留当前尝试
    if (invalidateAttempt) {
      invalidateMcpConnectAttempt(this.connectAttempts, serverId);
    }
    this.clearTimers(managed);
    if (managed.client) {
      try { await managed.client.close(); } catch (err) {
        aiLogger.warn(`[McpRuntime] 关闭 client 出错: ${String(err)}`);
      }
      managed.client = null;
    }
    // info 主动断开清除残留错误，避免旧 error 污染下次连接前的 UI 展示
    managed.lastError = null;
    this.setStatus(managed, 'disconnected');
    // info 通过统一写入入口清空缓存,触发 onToolsCacheUpdated 事件
    this.writeToolsCache(serverId, []);
    managed.resources = [];
    managed.prompts = [];
    managed.instructions = null;
    managed.reconnectAttempts = 0;
    mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'info', message: '已断开连接' });
  }

  // info 读取已持久化的授权资源线索（刷新路径复现 challenge 声明的 RFC 9728 元数据地址）
  private async loadAuthResourceHint(
    config: McpServerConfig,
  ): Promise<OAuthAuthResourceHint | undefined> {
    if (!config.baseUrl) return undefined;
    try {
      const { ElectronOAuthStorage } = await import('./oauth/storage');
      const hash = crypto.createHash('md5').update(config.baseUrl).digest('hex');
      return await new ElectronOAuthStorage(hash).getAuthResourceHint();
    } catch {
      return undefined;
    }
  }

  // info 持久化授权资源线索：challenge 同域地址优先，否则按 RFC 9728 路径推导；
  // info 保存前先脱敏（只保留地址与 scope，不含任何凭据原文）
  private async persistAuthChallengeHint(
    config: McpServerConfig,
    headers: readonly string[],
  ): Promise<void> {
    if (config.transport !== 'sse' && config.transport !== 'streamableHttp') return;
    if (!config.baseUrl) return;
    const parsed = parseAuthChallengeList(headers);
    const resourceMetadataUrl = resolveProtectedResourceMetadataUrl({
      serverUrl: config.baseUrl,
      ...(parsed.resourceMetadataUrl ? { challengeUrl: parsed.resourceMetadataUrl } : {}),
    });
    if (!resourceMetadataUrl && !parsed.scope) return;
    try {
      const { ElectronOAuthStorage } = await import('./oauth/storage');
      const hash = crypto.createHash('md5').update(config.baseUrl).digest('hex');
      await new ElectronOAuthStorage(hash).saveAuthResourceHint({
        ...(resourceMetadataUrl ? { resourceMetadataUrl } : {}),
        ...(parsed.scope ? { scope: parsed.scope } : {}),
      });
    } catch (err) {
      aiLogger.warn(
        `[McpRuntime] ${config.name} 授权资源线索写入失败: ${sanitizeMcpOAuthDiagnostic(
          err instanceof Error ? err.message : String(err),
        )}`,
      );
    }
  }

  // info 会话中凭据刷新（401/403 重新附加支撑）：
  // info 刷新失败按凭据失效/暂时失败分类；失败原因统一脱敏，不把 token 写进日志。
  // info 返回是否以可用连接重新附加；调用方只重试一次。
  private async reconnectForAuthRefresh(
    serverId: string,
    status: number | undefined,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (signal?.aborted) return false;
    const managed = this.servers.get(serverId);
    const config = managed?.config;
    // info 非 OAuth 远程 server 无 baseUrl：不刷新，仅重连一次保持既有自愈行为
    if (!config?.baseUrl) return this.reconnectForToolRetry(serverId);
    try {
      const provider = await this.loadPersistentAuthProvider(config);
      if (!provider) {
        const reason = '未检测到 OAuth 凭据，跳过静默刷新后重连一次';
        aiLogger.warn(`[McpRuntime] ${config.name} ${reason}`);
        mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'warn', message: reason });
        return this.reconnectForToolRetry(serverId);
      }
      const tokens = await provider.tokens();
      const baseUrl = config.baseUrl;
      // info RFC 9728：刷新时复现 challenge 声明的资源元数据地址与 scope，
      // info 使 token 请求携带正确 audience（不再退化为缺资源的默认刷新）
      const hint = await this.loadAuthResourceHint(config);
      const resourceMetadataUrl =
        hint?.resourceMetadataUrl ?? resolveProtectedResourceMetadataUrl({ serverUrl: baseUrl });
      const result = await runMcpOAuthSessionRefresh({
        status,
        signal,
        hasRefreshToken: Boolean(tokens?.refresh_token),
        refresh: async (refreshSignal) => {
          // info 同一 server 的并发刷新合并为一次；调用方取消只解除自身等待，deadline 取消 token 请求
          const outcome = await this.oauthRefreshCoordinator.run({
            key: baseUrl,
            signal: refreshSignal,
            task: async (taskSignal) => {
              const { auth } = await import('@modelcontextprotocol/sdk/client/auth');
              return auth(provider, {
                serverUrl: new URL(baseUrl),
                ...(resourceMetadataUrl ? { resourceMetadataUrl: new URL(resourceMetadataUrl) } : {}),
                ...(hint?.scope ? { scope: hint.scope } : {}),
                fetchFn: (input, init) =>
                  fetch(input, { ...init, signal: taskSignal }),
              });
            },
          });
          if (outcome !== 'AUTHORIZED') {
            throw new Error('silent OAuth provider requires interactive authorization');
          }
        },
        clearTokens: async () => {
          await provider.invalidateCredentials?.('tokens');
        },
        detach: () => this.disconnect(serverId),
        attach: async () => {
          if (signal?.aborted) return false;
          const info = await this.connect(serverId);
          return info.status === 'connected';
        },
      });
      const reason = sanitizeMcpOAuthDiagnostic(result.reason);
      const level = result.ok ? 'info' : 'warn';
      aiLogger[level](`[McpRuntime] ${config.name} ${reason}`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level, message: reason });
      return result.ok;
    } catch (error) {
      const reason = sanitizeMcpOAuthDiagnostic(
        error instanceof Error ? error.message : String(error),
      );
      aiLogger.warn(`[McpRuntime] ${config.name} 凭证刷新重连失败: ${reason}`);
      return false;
    }
  }

  // info 403 insufficient_scope step-up：并集 scope 后单飞走交互授权，成功以新身份重连。
  // info 失败/取消返回 false，由调用方原样透传 403，不 fail-open 也不循环。
  private async stepUpReauthorize(
    serverId: string,
    challenge: McpStepUpChallenge,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const managed = this.servers.get(serverId);
    const config = managed?.config;
    const baseUrl = config?.baseUrl;
    if (!managed || !config || !baseUrl) return false;
    if (config.transport !== 'sse' && config.transport !== 'streamableHttp') return false;
    if (signal?.aborted) return false;
    return mcpStepUpSingleFlight
      .run(serverId, async () => {
        if (signal?.aborted) return false;
        const hash = crypto.createHash('md5').update(baseUrl).digest('hex');
        const { ElectronOAuthStorage } = await import('./oauth/storage');
        const storage = new ElectronOAuthStorage(hash);
        const tokens = await storage.getTokens();
        const hint = await storage.getAuthResourceHint();
        const advertised = await fetchAdvertisedScopes({
          serverUrl: baseUrl,
          ...(challenge.resourceMetadataUrl
            ? { resourceMetadataUrl: challenge.resourceMetadataUrl }
            : {}),
        });
        // info 显式 oauth.scope 优先，不做 granted/advertised/challenged 并集
        const explicitScope = this.explicitOAuthScopes.get(serverId)?.trim();
        const scope = explicitScope
          ? resolveInitialOAuthScope({ explicitScope }).scope
          : mergeStepUpScopes({
              granted: typeof tokens?.scope === 'string' ? tokens.scope : '',
              advertised,
              challenged: challenge.scope ?? '',
            });
        const resourceMetadataUrl = resolveProtectedResourceMetadataUrl({
          serverUrl: baseUrl,
          ...(challenge.resourceMetadataUrl
            ? { challengeUrl: challenge.resourceMetadataUrl }
            : hint?.resourceMetadataUrl
              ? { challengeUrl: hint.resourceMetadataUrl }
              : {}),
        });
        // info 授权线索只含地址与 scope，不含任何凭据原文
        // info 会话拥有来源（mount/ephemeral）不把 scope 写回配置
        const persistScope = shouldPersistOAuthToConfig(this.getServerOrigin(serverId));
        await storage.saveAuthResourceHint({
          ...(resourceMetadataUrl ? { resourceMetadataUrl } : {}),
          ...(persistScope && scope ? { scope } : {}),
        });
        const events = new EventEmitter();
        const { OAuthCallbackServer } = await import('./oauth/callback');
        const callbackServer = new OAuthCallbackServer({
          port: 0,
          path: '/oauth/callback',
          events,
        });
        await callbackServer.start();
        try {
          const { McpOAuthClientProvider } = await import('./oauth/provider');
          const provider = new McpOAuthClientProvider({
            serverUrlHash: hash,
            callbackUrl: callbackServer.getCallbackUrl(),
            ...(scope ? { scopes: scope } : {}),
            // info step-up 真实授权地址同样回传授权治理 RPC
            onAuthorizationUrl: (url) => this.notifyAuthorizationUrl(serverId, url),
          });
          callbackServer.setExpectedStateProvider(() => provider.getAuthorizationState());
          // info 先备份旧 token：用户取消/授权失败时恢复，避免 step-up 反向丢凭据
          const previousTokens = await provider.tokens();
          await provider.invalidateCredentials?.('tokens');
          try {
            const { auth } = await import('@modelcontextprotocol/sdk/client/auth');
            let interactive = true;
            try {
              const outcome = await auth(provider, {
                serverUrl: new URL(baseUrl),
                ...(resourceMetadataUrl
                  ? { resourceMetadataUrl: new URL(resourceMetadataUrl) }
                  : {}),
                ...(scope ? { scope } : {}),
                fetchFn: (input, init) =>
                  fetch(input, { ...init, ...(signal ? { signal } : {}) }),
              });
              interactive = outcome !== 'AUTHORIZED';
            } catch (authError) {
              const name = authError instanceof Error ? authError.name : '';
              const message =
                authError instanceof Error ? authError.message : String(authError);
              if (name !== 'UnauthorizedError' && !message.includes('Unauthorized')) {
                throw authError;
              }
            }
            if (interactive) {
              const code = await callbackServer.waitForAuthCode(300_000);
              const finishTransport =
                config.transport === 'sse'
                  ? await buildSseTransport(config as unknown as McpServerConfig, provider)
                  : await buildStreamableHttpTransport(
                      config as unknown as McpServerConfig,
                      provider,
                    );
              await (
                finishTransport as SSEClientTransport | StreamableHTTPClientTransport
              ).finishAuth(code);
            }
            await this.disconnect(serverId);
            const info = await this.connect(serverId);
            return info.status === 'connected';
          } catch (error) {
            if (previousTokens) {
              try {
                await provider.saveTokens(previousTokens);
              } catch {
                // info 恢复失败只影响下次授权，不覆盖原始失败
              }
            }
            throw error;
          }
        } finally {
          await callbackServer.close();
        }
      })
      .catch((error: unknown) => {
        aiLogger.warn(
          `[McpRuntime] step-up 重授权失败: ${sanitizeMcpOAuthDiagnostic(
            error instanceof Error ? error.message : String(error),
          )}`,
        );
        return false;
      });
  }

  // info 工具调用级重连（无鉴权刷新）：断开旧连接后重建，成功返回 true。
  // info 仅服务「连接对象已陈旧」场景（对端重启/网络瞬断），重试恰一次由调用方判定把守
  private async reconnectForToolRetry(serverId: string): Promise<boolean> {
    try {
      await this.disconnect(serverId);
      const info = await this.connect(serverId);
      return info.status === 'connected';
    } catch (err) {
      aiLogger.warn(
        `[McpRuntime] 工具重试重连失败: ${sanitizeMcpOAuthDiagnostic(
          err instanceof Error ? err.message : String(err),
        )}`,
      );
      return false;
    }
  }

  // info 加载持久化 OAuth provider（远程 transport 用）：
  // info 存储中已有凭据（曾授权过）才挂 provider——静默恢复授权态（重启后免二次授权）；
  // info 静默模式 redirectToAuthorization 抛错替代弹浏览器（连接路径不允许用户交互，
  // info 需要交互的完整授权仍走 handleOAuthFlow 的浏览器流程）
  private async loadPersistentAuthProvider(
    config: McpServerConfig,
  ): Promise<import('@modelcontextprotocol/sdk/client/auth').OAuthClientProvider | undefined> {
    if (config.transport !== 'sse' && config.transport !== 'streamableHttp') return undefined;
    if (!config.baseUrl) return undefined;
    try {
      const { ElectronOAuthStorage } = await import('./oauth/storage');
      const serverUrlHash = crypto.createHash('md5').update(config.baseUrl).digest('hex');
      const storage = new ElectronOAuthStorage(serverUrlHash);
      const tokens = await storage.getTokens();
      if (!tokens) return undefined;
      const { McpOAuthClientProvider } = await import('./oauth/provider');
      const provider = new McpOAuthClientProvider({
        serverUrlHash,
        // info 占位回调：静默路径不打开浏览器；完整授权流程自建 provider 指定真实回调
        callbackUrl: 'http://127.0.0.1:0/oauth/callback',
        silent: true,
      });
      aiLogger.info(`[McpRuntime] ${config.name} 检测到存储 OAuth 凭据，静默恢复授权态`);
      return provider;
    } catch {
      return undefined;
    }
  }

  /** 移除 server 配置后清理运行时条目与日志缓冲（修复幽灵 runtime：getMcpList 持续返回已删除 server） */
  removeRuntimeEntry(serverId: string): void {
    const managed = this.servers.get(serverId);
    if (managed) {
      this.clearTimers(managed);
      this.servers.delete(serverId);
    }
    mcpServerLogBuffer.remove(serverId);
  }

  private async doConnect(
    managed: ManagedServer,
    skipHealthCheck: boolean,
    attempt: symbol,
  ): Promise<McpServerRuntimeInfo> {
    const { config } = managed;
    // info 建连取消信号：超时/失败时中止在途 stdio 建连（含 Windows PATH 解析）并清理子进程
    const connectAbort = new AbortController();

    try {
      this.setStatus(managed, 'connecting');
      aiLogger.info(`[McpRuntime] 正在连接 ${config.name} (${config.id})...`);
      mcpServerLogBuffer.append(config.id, { timestamp: Date.now(), level: 'info', message: '正在连接...' });

      // info 传输选择:stdio/inMemory 直连(候选为 null),sse/streamableHttp 按 baseUrl 降级候选
      // info 修复:候选列表由 getTransportCandidates 依据 config 动态决定,避免 stdio/inMemory 被错误覆盖
      // info 远程 transport 挂持久 OAuth provider：缓存 token 可用时 SDK 自动附加 Authorization，
      // info 过期 401 时 SDK 自动 refresh_token 刷新（会话中凭据自愈；存储无凭据时 provider 透传不影响首连流程）
      const persistentProvider = await this.loadPersistentAuthProvider(config);
      const transport = await runTransportFallback(
        getTransportCandidates(config as unknown as McpServerConfig),
        async (type) => {
          // info 降级候选覆盖传输类型；signal 贯穿建连，取消时中止在途创建
          const candidateConfig = type === undefined ? config : { ...config, transport: type };
          return createTransport({
            config: candidateConfig as unknown as McpServerConfig,
            authProvider: persistentProvider,
            signal: connectAbort.signal,
          });
        },
        isTransportFallbackError,
      );

      const client = new Client(
        { name: 'yuna-platform', version: '1.0.0' },
        { capabilities: {} },
      );

      // info 事件驱动断线检测（修复 60s 健康检查盲区）：transport 断开立即翻转状态并触发重连；
      // 守卫 managed.client === client 防旧 transport 误伤 OAuth 重连后的新 client；正常 disconnect 已先置 disconnected 不触发
      transport.onclose = () => {
        const m = this.servers.get(config.id);
        if (!m || m.client !== client || m.status !== 'connected') {
          return;
        }
        aiLogger.warn(`[McpRuntime] ${config.name} 连接关闭（transport onclose）`);
        mcpServerLogBuffer.append(config.id, { timestamp: Date.now(), level: 'warn', message: '连接关闭（transport onclose）' });
        this.setStatus(m, 'disconnected');
        m.client = null;
        this.scheduleReconnect(m);
      };
      transport.onerror = (err: Error) => {
        aiLogger.warn(
          `[McpRuntime] ${config.name} transport 错误: ${sanitizeMcpOAuthDiagnostic(err?.message ?? String(err))}`,
        );
      };

      // info 连接前挂载通知处理器
      this.setupNotificationHandlers(client, config.id);

      // info 带超时的连接（至少 120s，npx 下载包可能较慢）
      // info 若为 SSE/HTTP 且连接失败携带 auth 错误，触发 OAuth 授权流程
      const timeoutMs = Math.max(config.timeout || 120_000, 120_000);
      // info 超时 timer 句柄（成功/失败路径都要清理，防 120s 后空触发）
      let connectTimeout: ReturnType<typeof setTimeout> | undefined;
      let usedOAuthClient = false;
      try {
        await Promise.race([
          // info 初始化请求显式携带超时：SDK 默认 60s 会在 npx 首次下载包时提前失败，
          // info 外层 race 的 120s 窗口对 SDK 内部请求不生效
          client.connect(transport, { timeout: timeoutMs }),
          new Promise<never>((_, reject) =>
            connectTimeout = setTimeout(() => {
              // info 超时同时中止在途建连，避免 stdio 子进程/PATH 解析继续存活
              const timeoutError = new Error(`连接超时 ${timeoutMs}ms`);
              connectAbort.abort(timeoutError);
              reject(timeoutError);
            }, timeoutMs),
          ),
        ]);
      } catch (connectErr) {
        clearTimeout(connectTimeout);
        // info 建连失败后中止信号（幂等），让在途 stdio 创建尽早退出
        if (!connectAbort.signal.aborted) connectAbort.abort(connectErr);
        const rawErrMsg = connectErr instanceof Error ? connectErr.message : String(connectErr);
        const errName = connectErr instanceof Error ? connectErr.name : '';
        // info 仅在 SSE/HTTP 传输的 auth 错误时触发 OAuth
        if ((errName === 'UnauthorizedError' || rawErrMsg.includes('Unauthorized')) &&
            (config.transport === 'sse' || config.transport === 'streamableHttp')) {
          aiLogger.info(`[McpRuntime] ${config.name} 需要 OAuth 授权，启动回调服务器...`);
          // info challenge 若随错误文本透出 resource_metadata/scope，先固化供后续刷新复现
          const challengeParams = parseWwwAuthenticateChallenge(rawErrMsg);
          if (challengeParams.resourceMetadataUrl || challengeParams.scope) {
            await this.persistAuthChallengeHint(config, [rawErrMsg]);
          }
          // info 失败清理：旧 transport 已不可用（stdio 子进程/SSE socket 防泄漏），OAuth 走全新 transport
          await transport.close().catch(() => {});
          await this.handleOAuthFlow(
            config.id,
            client,
            transport as SSEClientTransport | StreamableHTTPClientTransport,
            managed,
          );
          // info OAuth 成功路径（修复：授权结果被旧 client 覆盖回 error）：
          // handleOAuthFlow 已将授权后的新 client 挂入 managed.client，本函数改用新 client 继续工具发现
          if (!managed.client) {
            throw new Error('OAuth 流程未产出可用 client');
          }
          usedOAuthClient = true;
          const oauthClient = managed.client;
          managed.client = oauthClient;
        } else {
          // info 失败清理：连接超时/失败时关闭 transport（stdio 子进程继续存活/SSE socket 未关的泄漏源）
          await transport.close().catch(() => {});
          throw connectErr;
        }
      } finally {
        clearTimeout(connectTimeout);
      }
      if (!usedOAuthClient) {
        managed.client = client;
      }

      // info 发现工具（cursor 循环分页聚合，：单次请求在 server 自定义
      // pageSize 时静默缺工具）
      const allTools: Array<{ name: string; description?: string; inputSchema?: unknown; annotations?: unknown }> = [];
      let toolsCursor: string | undefined = undefined;
      do {
        const toolsResult = await client.listTools({ cursor: toolsCursor });
        allTools.push(...(toolsResult.tools || []));
        toolsCursor = toolsResult.nextCursor;
      } while (toolsCursor);
      // info 连接期间被断开或新尝试接管：放弃发布本次工具与 connected 状态
      if (!this.isConnectAttemptCurrent(config.id, attempt)) {
        await client.close().catch(() => undefined);
        this.settleDisconnectedIfIdle(managed, config.id);
        return { serverId: config.id, status: 'disconnected' };
      }
      this.writeToolsCache(config.id, allTools.map((t) => ({
        name: t.name,
        description: t.description,
        // info 畸形 schema 兜底：undefined 与非对象真值（字符串/布尔）
        // 均替换为空 object schema，防直通 jsonSchema() 抛错致整轮 MCP 工具全灭
        inputSchema: normalizeMcpInputSchema(t.inputSchema),
        // info 注解提取（readOnlyHint 供防重放只读判定；畸形输入回退 undefined）
        annotations: extractToolAnnotations(t.annotations),
        serverId: config.id,
        serverName: config.name,
      })));
      // info 工具定义持久化落库（重启加速；异步不阻塞连接流程）
      void this.persistToolsCache(config.id, config as unknown as McpServerConfig, managed.tools);

      // info 获取 server 版本号
      try {
        const serverInfo = client.getServerVersion();
        managed.version = serverInfo?.version || null;
      } catch {
        managed.version = null;
      }

      // info 捕获 server 自述指令（无则保持 null；供系统稳定段注入）
      try {
        const rawInstructions = client.getInstructions();
        managed.instructions =
          typeof rawInstructions === 'string' && rawInstructions.trim() ? rawInstructions : null;
      } catch {
        managed.instructions = null;
      }

      // info 发现资源
      managed.resources = await this.listDiscoveredResources(config.id);

      // info 发现提示模板
      managed.prompts = await this.listDiscoveredPrompts(config.id);

      // info 先发布工具（通知 ToolRegistry 同步），再对外广播 connected：
      // info 消费方收到连接成功时工具已可用，消除「已连接但工具未就绪」空窗
      this.notifyToolListChanged(config.id);

      // info 连接成功清除残留错误，先置 lastError 再 setStatus 保证事件携带正确 error
      managed.lastError = null;
      this.setStatus(managed, 'connected');
      managed.reconnectAttempts = 0;
      // info 内置 server 跳过健康检查(inMemory transport 一次性,ping 失败重连会破坏 transport)
      if (!skipHealthCheck && !config.isBuiltin) {
        this.startHealthCheck(managed);
      }

      mcpServerLogBuffer.append(config.id, {
        timestamp: Date.now(),
        level: 'info',
        message: `连接成功，发现 ${managed.tools.length} 个工具，${managed.resources.length} 个资源，${managed.prompts.length} 个提示`,
      });

      aiLogger.info(`[McpRuntime] ${config.name} 连接成功`);
      return { serverId: config.id, status: 'connected', toolCount: managed.tools.length };
    } catch (err) {
      // info 失败兜底：中止信号幂等收口，确保在途建连不留悬挂任务
      if (!connectAbort.signal.aborted) connectAbort.abort(err);
      const errorMsg = sanitizeMcpOAuthDiagnostic(err instanceof Error ? err.message : String(err));
      // info 本次尝试已失效（用户断开/新尝试接管）：不写 error，按空闲口径收敛为 disconnected
      if (!this.isConnectAttemptCurrent(config.id, attempt)) {
        aiLogger.info(`[McpRuntime] ${config.name} 连接已被中止，保留当前状态`);
        this.settleDisconnectedIfIdle(managed, config.id);
        return {
          serverId: config.id,
          status: this.isServerIdle(config.id) ? 'disconnected' : 'connecting',
        };
      }
      aiLogger.error(`[McpRuntime] ${config.name} 连接失败: ${errorMsg}`);
      // info 先置 lastError 再 setStatus，保证状态事件携带正确 error
      managed.lastError = errorMsg;
      this.setStatus(managed, 'error');
      mcpServerLogBuffer.append(config.id, { timestamp: Date.now(), level: 'error', message: `连接失败: ${errorMsg}` });
      // info 重连链续接（修复退避第一步即断）：健康检查/断线触发的重连失败继续按退避序列重试直至 crashed；
      // info 建连类失败（DNS/socket-open/拒绝/不可达）即使首次连接也进入退避重试，网络恢复后自动连上；
      // info 其余首次连接失败（鉴权/协议/配置）仍由调用方决策，不自动续接
      if (managed.reconnectAttempts > 0 || isRetryableMcpConnectFailure(err)) {
        this.scheduleReconnect(managed);
      }
      return { serverId: config.id, status: 'error', error: errorMsg };
    }
  }

  // info 挂载 MCP SDK 通知处理器
  private setupNotificationHandlers(client: Client, serverId: string): void {
    client.setNotificationHandler(ToolListChangedNotificationSchema, async () => {
      aiLogger.info(`[McpRuntime] ${serverId} 工具列表变更，重新发现`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'info', message: '工具列表变更，自动刷新' });
      const managed = this.servers.get(serverId);
      const client = managed?.client;
      if (!managed || !client) return;
      // info 登记刷新任务：调用收尾的视图归属需要等这次刷新落库后再取工具快照
      const refresh = (async (): Promise<void> => {
        // info cursor 分页聚合（与 doConnect 同语义）
        const all: Array<{ name: string; description?: string; inputSchema?: unknown; annotations?: unknown }> = [];
        let cursor: string | undefined = undefined;
        do {
          const result = await client.listTools({ cursor });
          all.push(...(result.tools || []));
          cursor = result.nextCursor;
        } while (cursor);
        // info 通过统一写入入口更新缓存,触发 onToolsCacheUpdated 事件
        this.writeToolsCache(serverId, all.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: normalizeMcpInputSchema(t.inputSchema),
          // info 注解提取（与连接时工具发现同语义）
          annotations: extractToolAnnotations(t.annotations),
          serverId: managed.config.id,
          serverName: managed.config.name,
        })));
        // info 工具列表热更新后同步持久化落库
        void this.persistToolsCache(serverId, managed.config, managed.tools);
        // info 通知 ToolRegistry 同步
        this.notifyToolListChanged(serverId);
      })();
      this.toolRefreshBarrier.track(serverId, refresh);
      try {
        await refresh;
      } catch {
        // info 刷新失败保留旧工具快照，由后续同步或重连恢复
      }
    });

    client.setNotificationHandler(ResourceListChangedNotificationSchema, async () => {
      aiLogger.info(`[McpRuntime] ${serverId} 资源列表变更`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'info', message: '资源列表变更' });
      const managed = this.servers.get(serverId);
      if (managed?.client) {
        managed.resources = await this.listDiscoveredResources(serverId);
      }
    });

    client.setNotificationHandler(PromptListChangedNotificationSchema, async () => {
      aiLogger.info(`[McpRuntime] ${serverId} 提示模板列表变更`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'info', message: '提示模板列表变更' });
      const managed = this.servers.get(serverId);
      if (managed?.client) {
        managed.prompts = await this.listDiscoveredPrompts(serverId);
      }
    });

    // info 资源内容变更通知
    client.setNotificationHandler(ResourceUpdatedNotificationSchema, async (notification) => {
      aiLogger.info(`[McpRuntime] ${serverId} 资源更新: ${notification.params?.uri}`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'info', message: `资源更新: ${String(notification.params?.uri)}` });
    });

    // info 请求取消通知
    client.setNotificationHandler(CancelledNotificationSchema, async (notification) => {
      aiLogger.warn(`[McpRuntime] ${serverId} 请求被取消: ${notification.params?.requestId}`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'warn', message: `请求取消: ${String(notification.params?.requestId)}` });
    });

    // info 服务器日志消息
    client.setNotificationHandler(LoggingMessageNotificationSchema, async (notification) => {
      const level = notification.params?.level || 'info';
      const msg = notification.params?.data ? String(notification.params.data) : '无内容';
      aiLogger.info(`[McpRuntime] ${serverId} 日志(${level}): ${msg}`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: level as McpServerLogEntry['level'], message: msg });
    });
  }

  // info 调用工具
  // info 支持进度上报（onProgress 回调 + IPC 广播）和长时运行超时策略
  async callTool(
    serverId: string,
    toolName: string,
    args: unknown,
    callId?: string,
    onProgress?: (progress: number) => void,
  ): Promise<McpCallToolResponse> {
    const managed = this.servers.get(serverId);
    if (!managed || !managed.client) throw new Error(`MCP server ${serverId} 未连接`);
    // info 快速失败（修复 reconnecting/error 半死 client 走满超时）：仅 connected 状态放行调用
    if (managed.status !== 'connected') {
      throw new Error(
        `MCP server ${serverId} 未连接（当前状态: ${managed.status}${managed.lastError ? `, ${managed.lastError}` : ''}）`,
      );
    }

    // info 工具级管理:检查该工具是否被禁用
    if (managed.config.disabledTools?.includes(toolName)) {
      return {
        content: [{ type: 'text', text: `工具 "${toolName}" 已被禁用` }],
        isError: true,
      };
    }

    // info 源级策略:再次检查 disabledTools 的完整匹配规则
    // info 覆盖裸名/ID/完整限定名/通配符四种形式,防止工具级简单 includes 漏判
    const policyTool: McpPolicyTool = { name: toolName };
    if (isMcpToolDisabledBySource(
      {
        name: managed.config.name,
        disabledTools: managed.config.disabledTools,
      },
      policyTool,
    )) {
      aiLogger.warn(`[McpClientRuntime] 工具被源级策略禁用: ${toolName}`, {
        serverId,
        toolName,
      });
      return {
        content: [{ type: 'text', text: `工具 "${toolName}" 已被源级策略禁用` }],
        isError: true,
      };
    }

    const ctrl = new AbortController();
    const toolCallId = callId || `call_${Date.now()}`;
    this.activeToolCalls.set(toolCallId, ctrl);
    // info 本次调用起始时间（成功/失败均以此统计整体耗时）
    const callStartedAt = Date.now();

    // info 超时配置分层：env（部署级）> server 配置（0=关闭）> 默认 60s；关闭时不传 timeout
    const timeoutMs = resolveMcpToolTimeoutMs(managed.config.timeout);
    const isLongRunning = managed.config.longRunning === true;

    // info RequestOptions（类型安全，替代 as Record<string, unknown>）
    const requestOptions: RequestOptions = {
      signal: ctrl.signal,
      timeout: timeoutMs > 0 ? timeoutMs : undefined,
      resetTimeoutOnProgress: isLongRunning,
      maxTotalTimeout: isLongRunning ? MAX_TOTAL_TIMEOUT_LONG_RUNNING : undefined,
      onprogress: (progress: Progress) => {
        // info 计算进度比率（0-1）；total 缺失/为 0 时分母退化 + clamp 防越界（total 可靠时恒 ≤1）
        const ratio = Math.min(1, Math.max(0, progress.progress / (progress.total || 1)));
        // info 通知调用方回调（如流式执行链；逐帧可达，不受节流影响）
        try {
          onProgress?.(ratio);
        } catch (error) {
          aiLogger.warn('[McpClientRuntime] onProgress 回调异常', { error: String(error) });
        }
        // info 进度帧预处理：消息折叠单行 + home 缩写 + 行宽截断（计数后缀保可见）
        const frame: McpToolProgressPayload = {
          callId: toolCallId,
          progress: ratio,
          ...(progress.total !== undefined ? { total: progress.total } : {}),
          ...(progress.message !== undefined
            ? {
                message: formatMcpProgressText({
                  progress: progress.progress,
                  total: progress.total,
                  message: progress.message,
                  homeDir: os.homedir(),
                }),
              }
            : {}),
        };
        // info IPC 广播节流：窗口内合并，末帧必达
        this.emitToolCallProgressThrottled({
          serverId,
          final: isFinalProgressFrame({ progress: progress.progress, total: progress.total }),
          frame,
        });
      },
    };

    try {
      // info 出参三步清洗（剥习惯性意图字段 / 省略未填可选空占位 / 内部 URL 换本地路径）：
      // strict-schema server 拒收多余占位，外部进程无法读取内部 URL
      const toolDef = managed.tools.find((tool) => tool.name === toolName);
      const outboundArgs = await prepareOutboundMcpArgs({
        args,
        inputSchema: toolDef?.inputSchema,
        resolveUrl: createRouterOutboundUrlResolver(),
      });
      let result: {
        content?: unknown;
        structuredContent?: unknown;
        isError?: boolean;
        _meta?: Record<string, unknown>;
      };
      try {
        result = await managed.client.callTool(
          { name: toolName, arguments: outboundArgs },
          undefined,
          requestOptions,
        );
      } catch (callErr) {
        // info 会话中鉴权失败（401/403）：403 insufficient_scope 走 step-up，其余走链路刷新
        const authStatus = extractMcpAuthStatus(callErr);
        const stepUpChallenge =
          authStatus === 403 ? extractStepUpChallengeFromError(callErr) : undefined;
        if (
          stepUpChallenge &&
          !ctrl.signal.aborted &&
          (managed.config.transport === 'sse' || managed.config.transport === 'streamableHttp')
        ) {
          aiLogger.warn(
            `[McpRuntime] ${managed.config.name} 工具调用缺 scope，走 step-up 重授权后重试一次: ${toolName}`,
          );
          mcpServerLogBuffer.append(serverId, {
            timestamp: Date.now(), level: 'warn',
            message: `工具调用缺 scope，尝试 step-up 重授权后重试: ${toolName}`,
          });
          const reauthorized = await this.stepUpReauthorize(
            serverId,
            stepUpChallenge,
            ctrl.signal,
          );
          const retryManaged = this.servers.get(serverId);
          if (!reauthorized || !retryManaged?.client || retryManaged.status !== 'connected') {
            // info 授权取消/失败原样透传 403，不吞错
            throw callErr;
          }
          try {
            result = await retryManaged.client.callTool(
              { name: toolName, arguments: outboundArgs },
              undefined,
              requestOptions,
            );
          } catch {
            // info 重试一次仍失败：透传原始 403
            throw callErr;
          }
        } else if (
          isMcpAuthFailureStatus(authStatus) &&
          !ctrl.signal.aborted &&
          (managed.config.transport === 'sse' || managed.config.transport === 'streamableHttp')
        ) {
          aiLogger.warn(
            `[McpRuntime] ${managed.config.name} 工具调用遇 HTTP ${authStatus}，刷新凭据后重试: ${toolName}`,
          );
          mcpServerLogBuffer.append(serverId, {
            timestamp: Date.now(), level: 'warn',
            message: `工具调用遇 HTTP ${authStatus}，尝试凭据刷新后重试: ${toolName}`,
          });
          const reconnected = await this.reconnectForAuthRefresh(serverId, authStatus, ctrl.signal);
          if (reconnected) {
            const retryManaged = this.servers.get(serverId);
            if (retryManaged?.client && retryManaged.status === 'connected') {
              result = await retryManaged.client.callTool(
                { name: toolName, arguments: outboundArgs },
                undefined,
                requestOptions,
              );
            } else {
              throw callErr;
            }
          } else {
            throw callErr;
          }
        } else {
          // info 工具调用级重试判定：网络级/陈旧会话错误 → 重连恰一次后单次重试；
          // 非命中模式不重试；发送后断连的副作用工具由外层防重放拦截
          const retryDecision = resolveMcpToolCallRetry({
            error: callErr,
            readonlyTool: isMcpToolReadonly(this.findToolAnnotations(serverId, toolName)),
          });
          if (!retryDecision.retry || ctrl.signal.aborted) {
            throw callErr;
          }
          aiLogger.warn(
            `[McpRuntime] ${managed.config.name} 工具调用遇连接级失败（${retryDecision.reason}），重连后重试一次: ${toolName}`,
          );
          mcpServerLogBuffer.append(serverId, {
            timestamp: Date.now(), level: 'warn',
            message: `工具调用遇连接级失败，重连后重试一次: ${toolName}`,
          });
          const reconnected = await this.reconnectForToolRetry(serverId);
          const retryManaged = this.servers.get(serverId);
          if (reconnected && retryManaged?.client && retryManaged.status === 'connected') {
            result = await retryManaged.client.callTool(
              { name: toolName, arguments: outboundArgs },
              undefined,
              requestOptions,
            );
          } else {
            throw callErr;
          }
        }
      }

      // info 工具结果携带 WWW-Authenticate（isError + _meta）：insufficient_scope 走 step-up，
      // info 其余 challenge 沿用 401 刷新语义；两条路径都只重试一次
      const isRemoteTransport =
        managed.config.transport === 'sse' || managed.config.transport === 'streamableHttp';
      const stepUpChallenge = isRemoteTransport
        ? extractStepUpChallengeFromResult(result)
        : undefined;
      if (stepUpChallenge) {
        aiLogger.warn(
          `[McpRuntime] ${managed.config.name} 工具结果缺 scope，走 step-up 重授权后重试一次: ${toolName}`,
        );
        const reauthorized = await this.stepUpReauthorize(
          serverId,
          stepUpChallenge,
          ctrl.signal,
        );
        const retryManaged = this.servers.get(serverId);
        if (reauthorized && retryManaged?.client && retryManaged.status === 'connected') {
          try {
            result = await retryManaged.client.callTool(
              { name: toolName, arguments: outboundArgs },
              undefined,
              requestOptions,
            );
          } catch {
            // info 重试仍失败：保留原始 403 结果透传
          }
        }
      } else {
        const challenge = getMcpAuthChallenge(result);
        if (challenge && isRemoteTransport) {
          aiLogger.warn(`[McpRuntime] ${managed.config.name} 工具结果携带 WWW-Authenticate，刷新凭据后重试: ${toolName}`);
          // info 先固化 challenge 声明的资源元数据地址与 scope，供刷新路径按 RFC 9728 复现
          await this.persistAuthChallengeHint(managed.config, challenge.wwwAuthenticate);
          const reconnected = await this.reconnectForAuthRefresh(serverId, 401, ctrl.signal);
          const retryManaged = this.servers.get(serverId);
          if (reconnected && retryManaged?.client && retryManaged.status === 'connected') {
            result = await retryManaged.client.callTool(
              { name: toolName, arguments: outboundArgs },
              undefined,
              requestOptions,
            );
          }
        }
      }

      mcpServerLogBuffer.append(serverId, {
        timestamp: Date.now(), level: 'info',
        message: `调用工具: ${toolName}`,
      });

      // info 记录本次调用指标（isError 结果按失败计量，其余按成功计量）
      const durationMs = Date.now() - callStartedAt;
      if (result.isError) {
        managed.toolMetrics = recordMcpToolCallFailure({
          metrics: managed.toolMetrics,
          durationMs,
          errorMessage: extractMcpToolResultErrorText(result.content),
          now: Date.now(),
        });
      } else {
        managed.toolMetrics = recordMcpToolCallSuccess({
          metrics: managed.toolMetrics,
          durationMs,
        });
      }
      this.notifyToolMetricsChanged(managed);

      return {
        content: (result.content || []) as McpCallToolResponse['content'],
        structuredContent: result.structuredContent,
        isError: Boolean(result.isError),
      };
    } catch (err) {
      // info 记录失败指标（错误文本经脱敏与限长，附本次调用整体耗时）
      const failedManaged = this.servers.get(serverId) ?? managed;
      failedManaged.toolMetrics = recordMcpToolCallFailure({
        metrics: failedManaged.toolMetrics,
        durationMs: Date.now() - callStartedAt,
        errorMessage: err instanceof Error ? err.message : String(err),
        now: Date.now(),
      });
      this.notifyToolMetricsChanged(failedManaged);
      // info 超时/取消分层转译：取消优先于超时判定，避免用户中止被误报成超时（或反之）
      const kind = classifyMcpToolError(err, ctrl.signal.aborted);
      // info 防重放判定：请求已发出且响应未达（超时/连接中断）时，
      // 副作用工具可能已在服务端执行，不自动重发并返回明确错误
      const replayRisk = classifyMcpReplayRisk(err, kind);
      if (
        shouldBlockReplay({
          readonlyTool: isMcpToolReadonly(this.findToolAnnotations(serverId, toolName)),
          risk: replayRisk,
        })
      ) {
        const replayMsg = buildMcpReplayBlockedMessage(toolName, replayRisk);
        aiLogger.warn(`[McpRuntime] ${managed.config.name} 防重放拦截: ${replayMsg}`);
        mcpServerLogBuffer.append(serverId, {
          timestamp: Date.now(), level: 'error',
          message: replayMsg,
        });
        throw new Error(replayMsg);
      }
      if (kind !== 'other') {
        const rawMsg = sanitizeMcpOAuthDiagnostic(err instanceof Error ? err.message : String(err));
        const msg = buildMcpToolErrorMessage(kind, timeoutMs, toolName, rawMsg);
        mcpServerLogBuffer.append(serverId, {
          timestamp: Date.now(), level: kind === 'timeout' ? 'error' : 'warn',
          message: msg,
        });
        throw new Error(msg);
      }
      throw err;
    } finally {
      this.activeToolCalls.delete(toolCallId);
      // info 冲刷进度节流残留帧并清理窗口记账（防吞尾帧）
      this.flushToolCallProgress(serverId, toolCallId);
    }
  }

  // info 查找工具注解（防重放只读判定用；未发现的工具按副作用处理）
  private findToolAnnotations(serverId: string, toolName: string): McpToolAnnotations | undefined {
    const managed = this.servers.get(serverId);
    return managed?.tools.find((tool) => tool.name === toolName)?.annotations;
  }

  // info 进度广播节流发送：首帧/窗口外帧/末帧立即广播，窗口内帧合并为最新待发帧
  private emitToolCallProgressThrottled(payload: {
    // info 所属 server ID（与 callId 组成节流键）
    serverId: string;
    // info 是否末帧（完成帧必达）
    final: boolean;
    // info 广播载荷
    frame: McpToolProgressPayload;
  }): void {
    const key = `${payload.serverId}:${payload.frame.callId}`;
    const now = Date.now();
    const state = this.progressThrottleStates.get(key);
    const shouldSend = shouldBroadcastProgressFrame({
      lastSentAt: state?.lastSentAt ?? null,
      now,
      final: payload.final,
      windowMs: MCP_PROGRESS_THROTTLE_MS,
    });
    if (shouldSend) {
      if (state) {
        state.lastSentAt = now;
        state.pending = null;
      } else {
        this.progressThrottleStates.set(key, { lastSentAt: now, pending: null });
      }
      void this.broadcastToolCallProgress(payload.frame);
      return;
    }
    // info 窗口内合并：仅记录最新帧，等待末帧或调用结束冲刷
    if (state) {
      state.pending = payload.frame;
    } else {
      this.progressThrottleStates.set(key, { lastSentAt: now, pending: payload.frame });
    }
  }

  // info 冲刷指定调用的进度节流残留帧并清理记账（调用结束时调用）
  private flushToolCallProgress(serverId: string, callId: string): void {
    const key = `${serverId}:${callId}`;
    const state = this.progressThrottleStates.get(key);
    this.progressThrottleStates.delete(key);
    if (state?.pending) {
      void this.broadcastToolCallProgress(state.pending);
    }
  }

  // info 广播工具调用进度到所有渲染窗口
  // info 节流后的帧经此触达全部窗口（跨窗口广播既有行为保持）
  // info 测试环境无 electron 时静默跳过（动态 import 避免 jest 崩溃）
  private async broadcastToolCallProgress(payload: McpToolProgressPayload): Promise<void> {
    try {
      const { BrowserWindow } = await import('electron');
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(IpcMainKey.McpToolCallProgress, payload);
      }
    } catch {
      // info 测试环境无 electron,静默跳过
    }
  }

  async abortTool(callId: string): Promise<void> {
    const ctrl = this.activeToolCalls.get(callId);
    if (ctrl) {
      ctrl.abort();
      this.activeToolCalls.delete(callId);
    }
  }

  async listDiscoveredResources(serverId: string): Promise<McpResource[]> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) return [];
    try {
      const all: McpResource[] = [];
      let cursor: string | undefined = undefined;
      do {
        const result = await managed.client.listResources({ cursor });
        all.push(...(result.resources || []).map((r) => ({
          uri: r.uri,
          name: r.name,
          description: r.description,
          mimeType: r.mimeType,
        })));
        cursor = result.nextCursor;
      } while (cursor);
      return all;
    } catch {
      return [];
    }
  }

  /** 列举 server 广告的 URI 模板（resourceTemplates；internal-URL 模板匹配用） */
  async listDiscoveredResourceTemplates(
    serverId: string,
  ): Promise<Array<{ uriTemplate: string; name?: string; description?: string }>> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) return [];
    try {
      const all: Array<{ uriTemplate: string; name?: string; description?: string }> = [];
      let cursor: string | undefined = undefined;
      do {
        const result = await managed.client.listResources({ cursor });
        // info 协议：listResources 响应携带 resourceTemplates（与 resources 并列）
        const templates = (result as { resourceTemplates?: Array<{ uriTemplate: string; name?: string; description?: string }> })
          .resourceTemplates;
        for (const template of templates ?? []) {
          all.push({ uriTemplate: template.uriTemplate, name: template.name, description: template.description });
        }
        cursor = result.nextCursor;
      } while (cursor);
      return all;
    } catch {
      return [];
    }
  }

  async readResource(serverId: string, uri: string, options?: { signal?: AbortSignal }): Promise<McpResourceContent> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) throw new Error(`MCP server ${serverId} 未连接`);

    const result = await managed.client.readResource({ uri }, { signal: options?.signal });
    const contents = (result.contents ?? []) as Array<Record<string, unknown>>;
    const first = contents[0];
    // info 兼容形状：首块字段平铺（既有消费方），全部块附 contents 数组
    return {
      uri: typeof first?.uri === 'string' && first.uri ? first.uri : uri,
      mimeType: typeof first?.mimeType === 'string' ? first.mimeType : undefined,
      text: typeof first?.text === 'string' ? first.text : undefined,
      blob: typeof first?.blob === 'string' ? first.blob : undefined,
      contents: contents.map((c) => ({
        uri: typeof c.uri === 'string' ? c.uri : uri,
        mimeType: typeof c.mimeType === 'string' ? c.mimeType : undefined,
        text: typeof c.text === 'string' ? c.text : undefined,
        blob: typeof c.blob === 'string' ? c.blob : undefined,
      })),
    };
  }

  // info 列出提示模板（cursor 分页聚合）
  async listDiscoveredPrompts(serverId: string): Promise<McpPrompt[]> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) return [];
    try {
      const all: McpPrompt[] = [];
      let cursor: string | undefined = undefined;
      do {
        const result = await managed.client.listPrompts({ cursor });
        all.push(...(result.prompts || []).map((p) => ({
          name: p.name,
          description: p.description,
          arguments: p.arguments?.map((a) => ({
            name: a.name,
            description: a.description,
            required: a.required,
          })),
        })));
        cursor = result.nextCursor;
      } while (cursor);
      // info 拉取成功回写缓存，后续 getPrompt 直接命中声明参数
      managed.prompts = all;
      managed.promptsFetchFailedUntil = 0;
      return all;
    } catch {
      // info 失败登记短 TTL 负缓存，避免每轮调用重复拉取
      managed.promptsFetchFailedUntil = Date.now() + PROMPTS_NEGATIVE_CACHE_TTL_MS;
      return [];
    }
  }

  // info 获取提示模板内容（声明参数缺失位置映射所需缓存时按需拉取一次）
  async getPrompt(input: McpGetPromptInput): Promise<McpPromptContent> {
    const managed = this.servers.get(input.serverId);
    if (!managed?.client) throw new Error(`MCP server ${input.serverId} 未连接`);
    const tokens = input.tokens ?? [];
    const hasPositional = tokens.some((token) => token.length > 0 && token.indexOf('=') <= 0);
    let declared = managed.prompts.find((prompt) => prompt.name === input.name)?.arguments;
    // info 仅在确有位置 token 且缓存无声明时拉取列表，负缓存有效期内跳过重拉
    if (!declared && hasPositional && (managed.promptsFetchFailedUntil ?? 0) <= Date.now()) {
      const prompts = await this.listDiscoveredPrompts(input.serverId);
      declared = prompts.find((prompt) => prompt.name === input.name)?.arguments;
    }
    const args = resolvePromptArguments(declared, input.args, tokens);
    const params = Object.keys(args).length > 0
      ? { name: input.name, arguments: args }
      : { name: input.name };
    const result = await managed.client.getPrompt(params);
    return {
      messages: result.messages?.map((m) => ({
        role: m.role,
        content: m.content,
      })) || [],
    };
  }

  // info 工具列表缓存获取(由 McpToolAdapter 内部使用)
  // info 返回前过滤被源级策略禁用的工具,与 listToolsFromCache 行为一致
  getTools(serverId: string): McpTool[] {
    const managed = this.servers.get(serverId);
    if (!managed) return [];
    return filterEnabledTools(
      {
        name: managed.config.name,
        disabledTools: managed.config.disabledTools,
        disabledAutoApproveTools: managed.config.disabledAutoApproveTools,
      },
      managed.tools,
    );
  }

  // info 等待通知触发的工具列表刷新结算（调用收尾的会话视图归属用；永不抛出）
  async waitForToolListRefresh(serverId: string, timeoutMs?: number): Promise<void> {
    await this.toolRefreshBarrier.wait(serverId, timeoutMs);
  }

  // info 获取 server 日志
  getServerLogs(serverId: string): McpServerLogEntry[] {
    return mcpServerLogBuffer.get(serverId);
  }

  private startHealthCheck(managed: ManagedServer): void {
    this.clearTimers(managed);
    managed.healthCheckTimer = setInterval(async () => {
      if (!managed.client) return;
      // info ping 超时 timer 清理（修复每 60s 泄漏一个 5s timer 的慢性累积）
      let pingTimeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          managed.client.ping(),
          new Promise<never>((_, reject) => {
            pingTimeout = setTimeout(() => reject(new Error('ping 超时')), 5000);
          }),
        ]);
      } catch {
        aiLogger.warn(`[McpRuntime] ${managed.config.name} 健康检查失败，触发重连`);
        mcpServerLogBuffer.append(managed.config.id, { timestamp: Date.now(), level: 'warn', message: '健康检查失败，触发重连' });
        this.setStatus(managed, 'reconnecting');
        this.scheduleReconnect(managed);
      } finally {
        clearTimeout(pingTimeout);
      }
    }, HEALTH_CHECK_INTERVAL);
  }

  private clearTimers(managed: ManagedServer): void {
    if (managed.reconnectTimer) { clearTimeout(managed.reconnectTimer); managed.reconnectTimer = null; }
    if (managed.healthCheckTimer) { clearInterval(managed.healthCheckTimer); managed.healthCheckTimer = null; }
  }

  private scheduleReconnect(managed: ManagedServer): void {
    // info 内置 server(inMemory transport 一次性)不重连,避免破坏已消费的 transport
    if (managed.config.isBuiltin) {
      aiLogger.warn(`[McpRuntime] 内置 server ${managed.config.name} 跳过重连`);
      return;
    }

    // info 重连风暴熔断：滑动窗口内失联次数超限即停止自动重连（成功重连不清零，防「握手成功即退出」fork 风暴）
    const verdict = recordCrashAndCheck(managed.stormState, Date.now());
    if (!verdict.allowed) {
      // info 先置 lastError 再 setStatus，保证状态事件携带正确 error
      managed.lastError = `重连风暴防护：${verdict.windowMs / 1000}s 内失联 ${verdict.recentCount} 次，已停止自动重连（请检查 server 配置后手动重连）`;
      this.setStatus(managed, 'crashed');
      mcpServerLogBuffer.append(managed.config.id, { timestamp: Date.now(), level: 'error', message: managed.lastError });
      aiLogger.warn(`[McpRuntime] ${managed.config.name} 触发重连风暴熔断`);
      return;
    }

    if (!isRemoteTransport(managed.config.transport) && managed.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      // info 先置 lastError 再 setStatus，保证状态事件携带正确 error
      managed.lastError = `重连失败，已尝试 ${MAX_RECONNECT_ATTEMPTS} 次`;
      this.setStatus(managed, 'crashed');
      mcpServerLogBuffer.append(managed.config.id, { timestamp: Date.now(), level: 'error', message: managed.lastError });
      return;
    }

    // info 重连窗口暂停健康检查 ping（reconnectTimer 覆盖风险防护：clearTimers 会连重连 timer 一起清）
    if (managed.healthCheckTimer) {
      clearInterval(managed.healthCheckTimer);
      managed.healthCheckTimer = null;
    }

    // info 退避：梯子内按秒表；远程（sse/streamableHttp）梯子耗尽转 15s→5min 无限自愈
    // info computeReconnectDelayMs 对非远程梯子耗尽返回 null，但上方 crashed 分支已拦截
    const delay =
      computeReconnectDelayMs(managed.config.transport, managed.reconnectAttempts) ??
      MAX_RECONNECT_ATTEMPTS * 1000;
    managed.reconnectAttempts += 1;
    this.setStatus(managed, 'reconnecting');

    mcpServerLogBuffer.append(managed.config.id, {
      timestamp: Date.now(), level: 'info',
      message: `${Math.round(delay / 1000)}s 后重连（第 ${managed.reconnectAttempts} 次${!isRemoteTransport(managed.config.transport) ? '' : '，远程自愈'}）`,
    });

    // info 重连走 connect() 公共入口（pendingConnects 去重 + 信任门控），
    // 修复 timer 直调 doConnect 绕过去重与用户手动连接并发产生双 transport 双 client
    managed.reconnectTimer = setTimeout(async () => {
      managed.reconnectTimer = null;
      await this.connect(managed.config.id);
    }, delay);
  }

  // info 手动重连前解除重连风暴熔断（用户主动操作视为已知晓故障，允许重新计数）
  resetStormGuard(serverId: string): void {
    const managed = this.servers.get(serverId);
    if (managed) {
      resetReconnectStormState(managed.stormState);
    }
  }

  // info 信任 server 并自动连接
  async trustServer(serverId: string): Promise<McpServerRuntimeInfo> {
    await McpServerStore.updateConfig(serverId, { isTrusted: true });
    const managed = this.servers.get(serverId);
    if (managed) {
      managed.config.isTrusted = true;
    }
    this.resetStormGuard(serverId);
    return this.connect(serverId);
  }

  async shutdown(): Promise<void> {
    for (const [serverId] of this.servers) await this.disconnect(serverId);
    this.servers.clear();
    mcpServerLogBuffer.clearAll();
    aiLogger.info('[McpRuntime] 所有连接已关闭');
  }
}

export const McpClientRuntime = new McpClientRuntimeClass();
