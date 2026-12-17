// info DSH Bridge 服务端 — 单个 dsh 连接的控制面宿主
// info 在短生命周期本地 socket 上运行 net.Server，通过 dsh 自带的
// info JsonRpcLineTransport 说话 @yuan-platform/dsh-bridge 方法词汇表
// info 职责：ready 握手（认证）、宿主→插件请求（session/policy/context/command）、
// info 插件→宿主往返（工具调用、交互式审批）

import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { chmod, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import type {
  BridgeCommandResult,
  BridgeContextUsage,
  BridgeHostRequestMap,
  BridgeNotificationMap,
  BridgePluginRequestMap,
  BridgeToolCallResult,
} from '@yuan-platform/dsh-bridge';
import type { JsonRpcLineTransport } from '@deepseek-ai/dsh-sdk-protocol';

import { aiLogger } from '../../../logger';
import { ToolApprovalRegistry } from '../../core/tools/ToolApprovalRegistry';
import type { PendingApproval } from '../../../ai/tools/_shared/approvalTypes';
import type { RuntimeEventExt } from '../shared/types';

import { loadDshSdkProtocol } from './dshSdk';
import { DSH_TRANSPORT } from './dshStreamAdapter';

// info 日志实例
const logger = aiLogger;

// info dsh 连接专用审批注册表（按 approvalId 键控，close/abort 时定向清理）
// info 复用核心 ToolApprovalRegistry 类，注册时携带 topicId 以支持按会话批量中止
const dshApprovalRegistry = new ToolApprovalRegistry();

// info ready 握手超时（毫秒）
const READY_TIMEOUT_MS = 15_000;

// info DSH Bridge 服务端选项
export interface DshBridgeServerOptions {
  // info 会话 ID — 键控审批注册表，保证 close()/abort() 定位到正确的审批
  sessionId: string;
  // info 推送一个运行时中立事件到连接队列，宿主负责呈现
  emit: (event: RuntimeEventExt) => void;
  // info ask 时解析响应方可用性，热连接跟随当前轮次
  getInteractionState: () => { userResponse: 'stream' | 'message' | 'unavailable' };
  // info 将一个注册的 dsh 原生工具分派到 yuan 的进程内 MCP bridge
  onToolCall: (name: string, args: unknown, signal: AbortSignal) => Promise<BridgeToolCallResult>;
  // info 插件生命周期监听器上报的子代理驻留周期边缘
  onSubagentLifecycle?: (edge: BridgeNotificationMap['subagent/lifecycle']) => void;
  // info 插件转发的实时助手流帧（主会话与子会话共用；由连接层按 sessionId 路由）
  onAssistantStream?: (payload: BridgeNotificationMap['assistant/stream']) => void;
  // info 已接受 socket 完成认证的截止时间，同时约束 whenReady()
  readyTimeoutMs?: number;
}

// info 创建 bridge socket 路径
// info macOS 的 sun_path 上限约 104 字符，因此 socket 放在 tmpdir — 绝不放在 userData 下
function createBridgeSocketPath(): string {
  if (process.platform === 'win32') return `\\\\.\\pipe\\yuan-dsh-${randomUUID()}`;
  return path.join(os.tmpdir(), `yuan-dsh-${randomUUID().slice(0, 8)}.sock`);
}

// info DSH Bridge 服务端类
export class DshBridgeServer {
  // info socket 路径（只读）
  readonly socketPath = createBridgeSocketPath();
  // info 认证令牌（只读）
  readonly authenticationToken = randomBytes(32).toString('base64url');

  // info net 服务器实例
  private server?: net.Server;
  // info 已认证连接
  private connection?: net.Socket;
  // info JSON-RPC 传输层
  private transport?: JsonRpcLineTransport;
  // info 未认证 socket 集合
  private readonly unauthenticatedSockets = new Set<net.Socket>();
  // info 活跃工具调用（callId → AbortController）
  private readonly activeToolCalls = new Map<string, AbortController>();
  // info 是否已就绪
  private ready = false;
  // info 就绪等待者队列
  private readonly readyWaiters: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  // info 是否已关闭
  private closed = false;
  // info 就绪超时（毫秒）
  private readonly readyTimeoutMs: number;

  // info 构造函数
  constructor(private readonly options: DshBridgeServerOptions) {
    this.readyTimeoutMs = options.readyTimeoutMs ?? READY_TIMEOUT_MS;
  }

  // info 开始监听（在首个连接前加载 ESM-only 类，保证 accept 保持同步）
  async listen(): Promise<void> {
    const { JsonRpcLineTransport } = await loadDshSdkProtocol();
    const server = net.createServer((socket) => this.handleConnection(socket, JsonRpcLineTransport));
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.socketPath, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    if (process.platform !== 'win32') {
      await chmod(this.socketPath, 0o600).catch((error) => {
        logger.warn(`[DshBridgeServer] chmod bridge socket 失败: ${String(error)}`);
      });
    }
  }

  // info 当插件的 ready 请求通过认证时 resolve（插件随 composition 启动时连接）
  whenReady(timeoutMs = this.readyTimeoutMs): Promise<void> {
    if (this.ready) return Promise.resolve();
    if (this.closed) return Promise.reject(new Error('dsh bridge server is closed'));
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.readyWaiters.indexOf(waiter);
        if (index !== -1) this.readyWaiters.splice(index, 1);
        reject(new Error(`dsh bridge plugin did not report ready within ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();
      const waiter = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error: Error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      this.readyWaiters.push(waiter);
    });
  }

  // info 发送一个控制请求，插件返回错误响应时 reject
  request<M extends keyof BridgeHostRequestMap>(
    method: M,
    params: BridgeHostRequestMap[M]['params'],
    options?: { timeoutMs?: number },
  ): Promise<BridgeHostRequestMap[M]['result']> {
    const transport = this.transport;
    if (!transport || !this.connection || this.connection.destroyed) {
      return Promise.reject(new Error('dsh bridge plugin is not connected'));
    }
    if (options?.timeoutMs === undefined) {
      return transport.request(method, params) as Promise<BridgeHostRequestMap[M]['result']>;
    }
    // info 传输层无超时机制，abort 会丢弃挂起条目并以该原因 reject
    const { timeoutMs } = options;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error(`dsh bridge ${String(method)} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
    return (
      transport.request(method, params, controller.signal) as Promise<BridgeHostRequestMap[M]['result']>
    ).finally(() => clearTimeout(timer));
  }

  // info 查询插件 ctx.tokenMeter 对该连接会话的测量
  requestContextUsage(sessionId: string, options?: { timeoutMs?: number }): Promise<BridgeContextUsage> {
    return this.request('context/usage', { sessionId }, options).then((usage) => {
      if (typeof usage?.totalTokens !== 'number') throw new Error('dsh bridge returned no context usage payload');
      return usage;
    });
  }

  // info 通过插件的 ctx.commands 注册表分派一行 slash 命令
  // info 不设超时 — 命令可能包裹 LLM 往返（压缩），插件死亡时通过 socket 关闭 reject
  requestCommand(sessionId: string, line: string): Promise<BridgeCommandResult> {
    return this.request('command/execute', { sessionId, line });
  }

  // info 关闭服务端并释放全部资源
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    // info reject 所有挂起的宿主→插件请求
    this.transport?.close();
    this.transport = undefined;
    this.abortToolCalls();
    // info 拒绝该会话所有未决审批
    dshApprovalRegistry.abort(this.options.sessionId, 'dsh bridge server closed');
    for (const waiter of this.readyWaiters.splice(0)) waiter.reject(new Error('dsh bridge server closed'));
    for (const socket of this.unauthenticatedSockets) socket.destroy();
    this.unauthenticatedSockets.clear();
    this.connection?.destroy();
    this.connection = undefined;
    const server = this.server;
    this.server = undefined;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (process.platform !== 'win32') {
      await rm(this.socketPath, { force: true }).catch(() => undefined);
    }
  }

  // info 处理新连接（首请求必须是 ready 认证）
  private handleConnection(socket: net.Socket, Transport: typeof JsonRpcLineTransport): void {
    if (this.closed || this.connection) {
      socket.destroy();
      return;
    }
    this.unauthenticatedSockets.add(socket);
    const transport = new Transport(socket, socket);
    let authenticated = false;
    socket.setTimeout(this.readyTimeoutMs, () => socket.destroy());
    socket.on('error', (error) => logger.warn(`[DshBridgeServer] socket 错误: ${String(error)}`));
    socket.on('close', () => {
      this.unauthenticatedSockets.delete(socket);
      transport.close();
      if (this.connection === socket) {
        this.connection = undefined;
        this.transport = undefined;
        this.abortToolCalls();
      }
    });
    transport.onRequest(async (method, params) => {
      if (!authenticated) {
        if (method !== 'ready' || !this.authenticate(socket, transport, params)) {
          // info 在错误响应写出后再销毁，让对端可以诊断拒绝原因
          setImmediate(() => socket.destroy());
          throw new Error('dsh bridge authentication failed');
        }
        authenticated = true;
        return {};
      }
      return this.handleRequest(method, params);
    });
    transport.onNotification((method, params) => {
      if (!authenticated) return;
      if (method === 'tool/cancel') {
        const cancel = params as BridgeNotificationMap['tool/cancel'];
        if (cancel.sessionId === this.options.sessionId) this.activeToolCalls.get(cancel.callId)?.abort();
        return;
      }
      if (method === 'subagent/lifecycle') {
        this.options.onSubagentLifecycle?.(params as BridgeNotificationMap['subagent/lifecycle']);
      }
      if (method === 'assistant/stream') {
        this.options.onAssistantStream?.(params as BridgeNotificationMap['assistant/stream']);
      }
    });
    transport.start();
  }

  // info ready 握手认证（令牌恒时比较）
  private authenticate(
    socket: net.Socket,
    transport: JsonRpcLineTransport,
    params: Record<string, unknown>,
  ): boolean {
    if (this.closed || this.connection) return false;
    const { pid, token } = params as BridgePluginRequestMap['ready']['params'];
    if (!Number.isSafeInteger(pid) || typeof token !== 'string') return false;
    const expected = Buffer.from(this.authenticationToken);
    const received = Buffer.from(token);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return false;

    this.unauthenticatedSockets.delete(socket);
    socket.setTimeout(0);
    this.connection = socket;
    this.transport = transport;
    this.ready = true;
    for (const waiter of this.readyWaiters.splice(0)) waiter.resolve();
    return true;
  }

  // info 已认证请求分发
  private handleRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    // info 诊断临时：打印所有 plugin→host 请求方法（验证后移除）
    logger.info(`[DshBridgeServer] plugin→host: ${method}`);
    switch (method) {
      case 'tool/call':
        return this.handleToolCall(params as BridgePluginRequestMap['tool/call']['params']);
      case 'approval/ask':
        return this.handleApprovalAsk(params as BridgePluginRequestMap['approval/ask']['params']);
      case 'question/ask':
        return this.handleQuestionAsk(params as BridgePluginRequestMap['question/ask']['params']);
      default:
        return Promise.reject(new Error(`unknown dsh bridge method "${method}"`));
    }
  }

  // info 插件工具调用（校验会话与 callId 后分派）
  private async handleToolCall(call: BridgePluginRequestMap['tool/call']['params']): Promise<BridgeToolCallResult> {
    if (call.sessionId !== this.options.sessionId) throw new Error('dsh bridge tool call used the wrong session');
    if (!call.callId || this.activeToolCalls.has(call.callId)) {
      throw new Error('dsh bridge tool call id is missing or already active');
    }
    const controller = new AbortController();
    this.activeToolCalls.set(call.callId, controller);
    try {
      return await this.options.onToolCall(call.name, call.args, controller.signal);
    } finally {
      if (this.activeToolCalls.get(call.callId) === controller) this.activeToolCalls.delete(call.callId);
    }
  }

  // info 工具审批请求 — 通过审批注册表桥接到 yuan 现有审批卡片
  private handleApprovalAsk(
    ask: BridgePluginRequestMap['approval/ask']['params'],
  ): Promise<BridgePluginRequestMap['approval/ask']['result']> {
    const toolName = ask.toolName;
    const interactionState = this.options.getInteractionState();
    // info 无人值守轮次 — 立即失败关闭（协议线路上无原因通道）
    if (interactionState.userResponse === 'unavailable') return Promise.resolve({ outcome: 'rejected' });

    const approvalId = randomUUID();
    const toolCallId = ask.callId || approvalId;
    // info args 是协议 unknown（插件解析的模型输出），保留形状守卫
    const input = isRecord(ask.args) ? ask.args : {};
    return new Promise((resolve) => {
      const entry: Omit<PendingApproval, 'createdAt'> = {
        approvalId,
        toolCallId,
        topicId: this.options.sessionId,
        toolName,
        originalInput: { ...input },
        timeoutMs: 0, // info dsh 审批不设自动超时，由用户或连接关闭决定
        resolve: (decision) => {
          // info dsh 禁止改写工具输入，编辑输入的审批降级为拒绝
          if (decision.approved && decision.updatedInput) {
            logger.warn(`[DshBridgeServer] dsh 运行时不支持编辑工具输入，拒绝: tool=${toolName}`);
          }
          // info 拒绝原因透传插件 — 插件经 agent.inject 将其回注为工具反馈
          const rejectionReason =
            decision.approved && !decision.updatedInput ? undefined : (decision.reason?.trim() || undefined);
          resolve({
            outcome: decision.approved && !decision.updatedInput ? 'allowed-once' : 'rejected',
            ...(rejectionReason !== undefined ? { rejectionReason } : {}),
          });
        },
      };
      dshApprovalRegistry.register(entry);
      // info 通过运行时事件呈现审批卡片
      this.options.emit({
        type: 'tool-approval-request',
        data: {
          approvalId,
          toolCallId,
          toolName,
          input: { ...input },
          providerMetadata: { 'dsh-agent': { transport: DSH_TRANSPORT, toolName } },
        },
      });
    });
  }

  // info ctx.userQuestions 请求 — 仅桥接 plan-review 意图
  // info 落到现有审批面板上作为 exit_plan_mode 卡片
  // info dsh 的 approve 检查是字节严格 — 必须恰好是该意图的 approve 标签且无自定义文本
  // info 任何其他回答（空选择、可选反馈）都意味着继续规划
  private handleQuestionAsk(
    ask: BridgePluginRequestMap['question/ask']['params'],
  ): Promise<BridgePluginRequestMap['question/ask']['result']> {
    if (ask.sessionId !== this.options.sessionId) {
      return Promise.reject(new Error('dsh bridge question used the wrong session'));
    }
    const review = ask.questions.length === 1 ? ask.questions[0] : undefined;
    const intent = review?.intent;
    // info 诊断临时：打印被拒 question 的完整意图（验证后移除）
    if (!review || intent?.kind !== 'plan-review' || typeof review.detail !== 'string') {
      logger.warn(`[DshBridgeServer] question/ask 被拒: questions=${JSON.stringify(ask.questions).slice(0, 500)}`);
      return Promise.reject(new Error('only plan-review questions are bridged to the host'));
    }
    if (!ask.callId) return Promise.reject(new Error('dsh bridge plan review is missing its tool call id'));
    const interactionState = this.options.getInteractionState();
    if (interactionState.userResponse === 'unavailable') {
      return Promise.reject(new Error('no user is available to review the plan'));
    }
    const approvalId = randomUUID();
    const toolCallId = ask.callId;
    const input = { plan: review.detail };
    return new Promise((resolve) => {
      const entry: Omit<PendingApproval, 'createdAt'> = {
        approvalId,
        toolCallId,
        topicId: this.options.sessionId,
        toolName: 'exit_plan_mode',
        originalInput: { ...input },
        timeoutMs: 0, // info 计划评审不设自动超时
        resolve: (decision) => {
          if (decision.approved && !decision.updatedInput) {
            resolve({ answers: [{ id: review.id, selected: [intent.approve] }] });
            return;
          }
          const feedback = decision.reason?.trim();
          resolve({ answers: [{ id: review.id, selected: [], ...(feedback ? { custom: feedback } : {}) }] });
        },
      };
      dshApprovalRegistry.register(entry);
      this.options.emit({
        type: 'tool-approval-request',
        data: {
          approvalId,
          toolCallId,
          toolName: 'exit_plan_mode',
          input: { ...input },
          providerMetadata: { 'dsh-agent': { transport: DSH_TRANSPORT, toolName: 'exit_plan_mode' } },
        },
      });
    });
  }

  // info 中止全部活跃工具调用
  private abortToolCalls(): void {
    for (const controller of this.activeToolCalls.values()) controller.abort();
    this.activeToolCalls.clear();
  }
}

// info 值形状守卫（对象且非数组）
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
