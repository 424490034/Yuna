// info MCP 客户端运行时
// info 管理 MCP Client 生命周期：连接、断开、工具发现、健康检查、重连、通知、资源/提示管理

import crypto from 'node:crypto';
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
import { createTransport } from './transport/index';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { mcpServerLogBuffer } from './ServerLogBuffer';
import { aiLogger } from '../../logger';
import type {
  McpServerConfig,
  McpServerRuntimeState,
  McpServerRuntimeInfo,
  McpTool,
  McpCallToolResponse,
  McpResource,
  McpResourceContent,
  McpPrompt,
  McpPromptContent,
  McpServerLogEntry,
} from './types';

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
}

const RECONNECT_DELAYS = [1, 2, 4, 8, 16];
const MAX_RECONNECT_ATTEMPTS = 5;
const HEALTH_CHECK_INTERVAL = 60_000;

class McpClientRuntimeClass {
  private servers = new Map<string, ManagedServer>();
  // info 防止并发重复连接
  private pendingConnects = new Map<string, Promise<McpServerRuntimeInfo>>();
  // info 活跃的工具调用 (callId → AbortController)
  private activeToolCalls = new Map<string, AbortController>();

  // info 工具列表变更回调（由 McpService 注册，通知 ToolRegistry 同步）
  private onToolListChangedCallback: ((serverId: string) => void) | null = null;

  // info 多监听器支持（SDK 桥接等订阅者）
  private toolListChangedListeners: Array<(serverId: string) => void> = [];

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

  getRuntimeInfo(serverId: string): McpServerRuntimeInfo {
    const managed = this.servers.get(serverId);
    if (!managed) return { serverId, status: 'disconnected' };
    return {
      serverId,
      status: managed.status,
      toolCount: managed.tools.length,
      error: managed.lastError || undefined,
      version: managed.version || undefined,
      tools: managed.tools,
    };
  }

  getAllRuntimeInfos(): Record<string, McpServerRuntimeInfo> {
    const result: Record<string, McpServerRuntimeInfo> = {};
    for (const [serverId] of this.servers) {
      result[serverId] = this.getRuntimeInfo(serverId);
    }
    return result;
  }

  async connect(serverId: string): Promise<McpServerRuntimeInfo> {
    // info 并发去重
    const pending = this.pendingConnects.get(serverId);
    if (pending) return pending;

    const promise = this._connect(serverId, false);
    this.pendingConnects.set(serverId, promise);
    try {
      return await promise;
    } finally {
      this.pendingConnects.delete(serverId);
    }
  }

  // info 启动期专用:连接内置 server
  // info 内置 server 的 inMemory transport 是一次性消费的,不可断开/重连,因此跳过健康检查
  async connectBuiltin(serverId: string): Promise<McpServerRuntimeInfo> {
    const pending = this.pendingConnects.get(serverId);
    if (pending) return pending;

    const promise = this._connect(serverId, true);
    this.pendingConnects.set(serverId, promise);
    try {
      return await promise;
    } finally {
      this.pendingConnects.delete(serverId);
    }
  }

  private async _connect(
    serverId: string,
    skipHealthCheck: boolean,
  ): Promise<McpServerRuntimeInfo> {
    const config = await McpServerStore.getById(serverId);
    if (!config) return { serverId, status: 'error', error: '配置不存在' };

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
      };
      this.servers.set(serverId, managed);
    } else {
      managed.config = config as unknown as McpServerConfig;
    }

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
      await this.disconnect(serverId);
    }

    // info Server 信任机制：stdio server 未信任时不启动子进程
    if (config.transport === 'stdio' && !config.isTrusted && !config.isBuiltin) {
      managed.status = 'pending-trust';
      managed.lastError = '等待用户确认信任';
      return {
        serverId: config.id,
        status: 'pending-trust',
        error: '等待用户确认信任',
      };
    }

    return this.doConnect(managed, skipHealthCheck);
  }

  // info OAuth 授权流程:启动回调→创建带 authProvider 的 transport→SDK 自动弹浏览器→finishAuth→重建
  // info 仅在 SSE/StreamableHttp 传输且收到 UnauthorizedError 时调用
  private async handleOAuthFlow(
    serverId: string,
    _client: Client,
    transport: SSEClientTransport | StreamableHTTPClientTransport,
    managed: ManagedServer,
  ): Promise<void> {
    const config = await McpServerStore.getById(serverId);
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
      const { McpOAuthClientProvider } = await import('./oauth/provider');
      const provider = new McpOAuthClientProvider({
        serverUrlHash: config.baseUrl ? crypto.createHash('md5').update(config.baseUrl).digest('hex') : config.id,
        callbackUrl,
      });

      // info 3. 重新创建 transport(附上 authProvider,SDK 自动处理浏览器打开+token 管理)
      const { buildSseTransport, buildStreamableHttpTransport } = await import('./transport/index');
      const authTransport = config.transport === 'sse'
        ? await buildSseTransport(config as unknown as McpServerConfig, provider)
        : await buildStreamableHttpTransport(config as unknown as McpServerConfig, provider);
      const authFinishable = authTransport as SSEClientTransport | StreamableHTTPClientTransport;

      // info 4. 带 authProvider 的 transport 尝试连接
      // info    SDK 会在检测到 401 时自动调用 provider.redirectToAuthorization → 打开浏览器 → 抛 UnauthorizedError
      const authClient = new Client(
        { name: 'yuan-platform', version: '1.0.0' },
        { capabilities: {} },
      );
      this.setupNotificationHandlers(authClient, config.id);
      try {
        await authClient.connect(authTransport);
        // info 意外成功(缓存 token 有效,直接可用)
        managed.client = authClient;
        return;
      } catch (authErr) {
        // info 预期行为:SDK 打开浏览器后抛出 UnauthorizedError
        const _authMsg = authErr instanceof Error ? authErr.message : String(authErr);
        aiLogger.info(`[McpRuntime] ${config.name} 等待浏览器授权...`);
      }

      // info 5. 等待用户授权 + 回调
      const code = await callbackServer.waitForAuthCode(300_000);

      // info 6. 完成 PKCE 交换(transport 用 provider 读写 codeVerifier/tokens)
      await authFinishable.finishAuth(code);

      // info 7. 创建最终 transport + Client 重建连接(此时 token 已通过 provider 持久化)
      const { createTransport } = await import('./transport/index');
      const finalTransport = await createTransport(config as unknown as McpServerConfig);
      const finalClient = new Client(
        { name: 'yuan-platform', version: '1.0.0' },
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

  async disconnect(serverId: string): Promise<void> {
    const managed = this.servers.get(serverId);
    if (!managed) return;

    this.clearTimers(managed);
    if (managed.client) {
      try { await managed.client.close(); } catch (err) {
        aiLogger.warn(`[McpRuntime] 关闭 client 出错: ${String(err)}`);
      }
      managed.client = null;
    }

    managed.status = 'disconnected';
    managed.tools = [];
    managed.resources = [];
    managed.prompts = [];
    managed.reconnectAttempts = 0;
    mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'info', message: '已断开连接' });
  }

  private async doConnect(
    managed: ManagedServer,
    skipHealthCheck = false,
  ): Promise<McpServerRuntimeInfo> {
    const { config } = managed;

    try {
      managed.status = 'connecting';
      aiLogger.info(`[McpRuntime] 正在连接 ${config.name} (${config.id})...`);
      mcpServerLogBuffer.append(config.id, { timestamp: Date.now(), level: 'info', message: '正在连接...' });

      const transport = await createTransport(config as unknown as McpServerConfig);

      const client = new Client(
        { name: 'yuan-platform', version: '1.0.0' },
        { capabilities: {} },
      );

      // info 连接前挂载通知处理器
      this.setupNotificationHandlers(client, config.id);

      // info 带超时的连接（至少 120s，npx 下载包可能较慢）
      // info 若为 SSE/HTTP 且连接失败携带 auth 错误，触发 OAuth 授权流程
      const timeoutMs = Math.max(config.timeout || 120_000, 120_000);
      try {
        await Promise.race([
          client.connect(transport),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`连接超时 ${timeoutMs}ms`)), timeoutMs),
          ),
        ]);
      } catch (connectErr) {
        const errMsg = connectErr instanceof Error ? connectErr.message : String(connectErr);
        const errName = connectErr instanceof Error ? connectErr.name : '';
        // info 仅在 SSE/HTTP 传输的 auth 错误时触发 OAuth
        if ((errName === 'UnauthorizedError' || errMsg.includes('Unauthorized')) &&
            (config.transport === 'sse' || config.transport === 'streamableHttp')) {
          aiLogger.info(`[McpRuntime] ${config.name} 需要 OAuth 授权，启动回调服务器...`);
          await this.handleOAuthFlow(
            config.id,
            client,
            transport as SSEClientTransport | StreamableHTTPClientTransport,
            managed,
          );
        } else {
          throw connectErr;
        }
      }
      managed.client = client;

      // info 发现工具
      const toolsResult = await client.listTools();
      managed.tools = (toolsResult.tools || []).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema as Record<string, unknown>,
        serverId: config.id,
        serverName: config.name,
      }));

      // info 获取 server 版本号
      try {
        const serverInfo = client.getServerVersion();
        managed.version = serverInfo?.version || null;
      } catch {
        managed.version = null;
      }

      // info 发现资源
      managed.resources = await this.listDiscoveredResources(config.id);

      // info 发现提示模板
      managed.prompts = await this.listDiscoveredPrompts(config.id);

      managed.status = 'connected';
      managed.reconnectAttempts = 0;
      managed.lastError = null;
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
      const errorMsg = err instanceof Error ? err.message : String(err);
      aiLogger.error(`[McpRuntime] ${config.name} 连接失败: ${errorMsg}`);
      managed.status = 'error';
      managed.lastError = errorMsg;
      mcpServerLogBuffer.append(config.id, { timestamp: Date.now(), level: 'error', message: `连接失败: ${errorMsg}` });
      return { serverId: config.id, status: 'error', error: errorMsg };
    }
  }

  // info 挂载 MCP SDK 通知处理器
  private setupNotificationHandlers(client: Client, serverId: string): void {
    client.setNotificationHandler(ToolListChangedNotificationSchema, async () => {
      aiLogger.info(`[McpRuntime] ${serverId} 工具列表变更，重新发现`);
      mcpServerLogBuffer.append(serverId, { timestamp: Date.now(), level: 'info', message: '工具列表变更，自动刷新' });
      const managed = this.servers.get(serverId);
      if (managed?.client) {
        try {
          const result = await managed.client.listTools();
          managed.tools = (result.tools || []).map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema as Record<string, unknown>,
            serverId: managed.config.id,
            serverName: managed.config.name,
          }));
          // info 通知 ToolRegistry 同步
          this.notifyToolListChanged(serverId);
        } catch { /* 静默处理 */ }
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
  async callTool(
    serverId: string,
    toolName: string,
    args: unknown,
    callId?: string,
  ): Promise<McpCallToolResponse> {
    const managed = this.servers.get(serverId);
    if (!managed || !managed.client) throw new Error(`MCP server ${serverId} 未连接`);

    // info 工具级管理：检查该工具是否被禁用
    if (managed.config.disabledTools?.includes(toolName)) {
      return {
        content: [{ type: 'text', text: `工具 "${toolName}" 已被禁用` }],
        isError: true,
      };
    }

    const ctrl = new AbortController();
    const toolCallId = callId || `call_${Date.now()}`;
    this.activeToolCalls.set(toolCallId, ctrl);

    try {
      // info MCP 工具调用超时（默认 60s），防止 MCP server 无响应时永久挂起
      // info 复用 doConnect 中 Promise.race + setTimeout 模式（行 275-280）
      const timeoutMs = managed.config.timeout || 60_000;
      const result = await Promise.race([
        managed.client.callTool(
          { name: toolName, arguments: args as Record<string, unknown> },
          undefined,
          { signal: ctrl.signal } as Record<string, unknown>,
        ),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => {
            // info 取消底层请求
            ctrl.abort();
            reject(new Error(`MCP 工具 "${toolName}" 调用超时 ${(timeoutMs / 1000).toFixed(0)}s`));
          }, timeoutMs);
          // info N10: unref 防止定时器阻止进程退出
          timer.unref?.();
        }),
      ]);

      mcpServerLogBuffer.append(serverId, {
        timestamp: Date.now(), level: 'info',
        message: `调用工具: ${toolName}`,
      });

      return {
        content: (result.content || []) as McpCallToolResponse['content'],
        isError: Boolean(result.isError),
      };
    } finally {
      this.activeToolCalls.delete(toolCallId);
    }
  }

  async abortTool(callId: string): Promise<void> {
    const ctrl = this.activeToolCalls.get(callId);
    if (ctrl) {
      ctrl.abort();
      this.activeToolCalls.delete(callId);
    }
  }

  // info 列出资源
  async listDiscoveredResources(serverId: string): Promise<McpResource[]> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) return [];
    try {
      const result = await managed.client.listResources();
      return (result.resources || []).map((r) => ({
        uri: r.uri,
        name: r.name,
        description: r.description,
        mimeType: r.mimeType,
      }));
    } catch {
      return [];
    }
  }

  // info 读取资源
  async readResource(serverId: string, uri: string): Promise<McpResourceContent> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) throw new Error(`MCP server ${serverId} 未连接`);

    const result = await managed.client.readResource({ uri });
    const content = result.contents?.[0];
    const raw = content as Record<string, unknown>;
    return {
      uri: content?.uri || uri,
      mimeType: content?.mimeType,
      text: typeof raw.text === 'string' ? raw.text : undefined,
      blob: typeof raw.blob === 'string' ? raw.blob : undefined,
    };
  }

  // info 列出提示模板
  async listDiscoveredPrompts(serverId: string): Promise<McpPrompt[]> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) return [];
    try {
      const result = await managed.client.listPrompts();
      return (result.prompts || []).map((p) => ({
        name: p.name,
        description: p.description,
        arguments: p.arguments?.map((a) => ({
          name: a.name,
          description: a.description,
          required: a.required,
        })),
      }));
    } catch {
      return [];
    }
  }

  // info 获取提示模板内容
  async getPrompt(serverId: string, name: string, args?: Record<string, string>): Promise<McpPromptContent> {
    const managed = this.servers.get(serverId);
    if (!managed?.client) throw new Error(`MCP server ${serverId} 未连接`);
    const result = await managed.client.getPrompt({ name, arguments: args });
    return {
      messages: result.messages?.map((m) => ({
        role: m.role,
        content: m.content,
      })) || [],
    };
  }

  // info 工具列表缓存获取(由 McpToolAdapter 内部使用)
  getTools(serverId: string): McpTool[] {
    return this.servers.get(serverId)?.tools || [];
  }

  // info 获取 server 日志
  getServerLogs(serverId: string): McpServerLogEntry[] {
    return mcpServerLogBuffer.get(serverId);
  }

  private startHealthCheck(managed: ManagedServer): void {
    this.clearTimers(managed);
    managed.healthCheckTimer = setInterval(async () => {
      if (!managed.client) return;
      try {
        await Promise.race([
          managed.client.ping(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('ping 超时')), 5000),
          ),
        ]);
      } catch {
        aiLogger.warn(`[McpRuntime] ${managed.config.name} 健康检查失败，触发重连`);
        mcpServerLogBuffer.append(managed.config.id, { timestamp: Date.now(), level: 'warn', message: '健康检查失败，触发重连' });
        managed.status = 'reconnecting';
        this.scheduleReconnect(managed);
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

    if (managed.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      managed.status = 'crashed';
      managed.lastError = `重连失败，已尝试 ${MAX_RECONNECT_ATTEMPTS} 次`;
      mcpServerLogBuffer.append(managed.config.id, { timestamp: Date.now(), level: 'error', message: managed.lastError });
      return;
    }

    const delay = RECONNECT_DELAYS[managed.reconnectAttempts] * 1000;
    managed.reconnectAttempts += 1;
    managed.status = 'reconnecting';

    mcpServerLogBuffer.append(managed.config.id, {
      timestamp: Date.now(), level: 'info',
      message: `${delay / 1000}s 后重连（第 ${managed.reconnectAttempts} 次）`,
    });

    managed.reconnectTimer = setTimeout(async () => {
      managed.reconnectTimer = null;
      await this.doConnect(managed);
    }, delay);
  }

  // info 信任 server 并自动连接
  async trustServer(serverId: string): Promise<McpServerRuntimeInfo> {
    await McpServerStore.updateConfig(serverId, { isTrusted: true });
    const managed = this.servers.get(serverId);
    if (managed) {
      managed.config.isTrusted = true;
    }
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
