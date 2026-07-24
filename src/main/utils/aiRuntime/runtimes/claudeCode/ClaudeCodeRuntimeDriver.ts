// info Claude Agent SDK 运行时驱动
// info 核心运行时，驱动 SDK query() 异步迭代器
// info 管理连接生命周期：connect() / runQueryLoop() / disconnect()

import {
  query,
  type Options,
  type Query,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { aiLogger } from '../../../logger';
import {
  ClaudeCodeStreamAdapter,
  type ChunkCallback,
} from './ClaudeCodeStreamAdapter';
import { toolApprovalRegistry } from './ToolApprovalRegistry';
import type { UIMessageChunk } from 'ai';
import {
  getSteerHolder,
  removeSteerHolder,
  type AgentRuntimeUserInput,
  type RuntimeEventExt,
  type ConnectionConfigFacts,
} from './types';
import {
  deriveConnectionConfig,
  rebuildSignature,
  hasConnectionConfigChanged,
  logConnectionConfigChange,
  deriveToolPolicyFacts,
  toolPolicyFactsEqual,
  type ToolPolicyFacts,
} from './agentSessionWarmup';
import {
  ClaudeCodeWarmQueryManager,
  createClaudeCodeWarmQuerySignature,
  stripWarmQueryOptions,
} from './ClaudeCodeWarmQueryManager';
import {
  sweepClaudeSessionFiles,
  type AgentSessionLiveIndex,
} from './sessionFileSweep';

const logger = aiLogger;

// info 运行时状态
export type RuntimeState =
  'idle' | 'connected' | 'streaming' | 'disconnected' | 'error';

// info 运行时驱动选项
export interface RuntimeDriverOptions {
  // info 会话 ID，用于日志追踪
  sessionId: string;
  // info 流式块回调
  onChunk: ChunkCallback;
  // info 完成回调
  onDone?: () => void;
  // info 错误回调
  onError?: (error: Error) => void;
  // info 运行时事件回调（state-change / steer-boundary / steer-undelivered 等）
  onEvent?: (event: RuntimeEventExt) => void;
  // info 外部中止信号（可选，连接时创建 AbortController 并桥接）
  abortSignal?: AbortSignal;
}

// info 运行时事件
export interface RuntimeEvent {
  type: 'state-change' | 'chunk' | 'done' | 'error';
  data?: unknown;
}

// info ============ 异步事件队列 ============

// info 通用异步事件队列，支持 push/close 和 AsyncIterable 接口
// info 用于驱动事件流，支持生产者和消费者模式
class AsyncEventQueue<T> implements AsyncIterable<T> {
  private readonly items: T[] = [];
  private readonly waiters: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;

  push(item: T): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter({ value: item, done: false });
      return;
    }
    this.items.push(item);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const waiter of this.waiters) {
      waiter({ value: undefined as T, done: true });
    }
    this.waiters.length = 0;
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item) return Promise.resolve({ value: item, done: false });
        if (this.closed)
          return Promise.resolve({ value: undefined as T, done: true });
        return new Promise<IteratorResult<T>>((resolve) => {
          this.waiters.push(resolve);
        });
      },
    };
  }
}

// info SDK 输入队列
// info 用于向 Claude Code SDK 推送用户消息的异步队列
// info 实现了 AsyncIterable<SDKUserMessage>，可作为 SDK query() 的 prompt 输入源
class SdkInputQueue implements AsyncIterable<SDKUserMessage> {
  private readonly messages: SDKUserMessage[] = [];
  private waitResolve?: (value: IteratorResult<SDKUserMessage>) => void;
  private closed = false;

  push(message: SDKUserMessage): void {
    if (this.closed) return;
    if (this.waitResolve) {
      const resolve = this.waitResolve;
      this.waitResolve = undefined;
      resolve({ value: message, done: false });
      return;
    }
    this.messages.push(message);
  }

  close(): void {
    this.closed = true;
    if (this.waitResolve) {
      const resolve = this.waitResolve;
      this.waitResolve = undefined;
      resolve({ value: undefined as unknown as SDKUserMessage, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const next = this.messages.shift();
        if (next) return Promise.resolve({ value: next, done: false });
        if (this.closed)
          return Promise.resolve({
            value: undefined as unknown as SDKUserMessage,
            done: true,
          });
        return new Promise<IteratorResult<SDKUserMessage>>((resolve) => {
          this.waitResolve = resolve;
        });
      },
    };
  }
}

// info ============ ClaudeCodeRuntimeConnection 内部类 ============

// info 连接管理内部类
// info 封装 SDK query 实例、AbortController、连接配置事实的管理
// info 职责：连接创建/销毁/中止/热更新/Steer 消息注入
// info 由 ClaudeCodeRuntimeDriver 内部使用，不对外暴露
class ClaudeCodeRuntimeConnection {
  private readonly eventQueue = new AsyncEventQueue<RuntimeEventExt>();
  private readonly sdkInputQueue = new SdkInputQueue();
  private queryInstance: Query | null = null;
  private abortController: AbortController | null = null;
  private lastConnectionConfigFacts: ConnectionConfigFacts | null = null;
  private lastToolPolicyFacts: ToolPolicyFacts | null = null;
  private readonly sessionId: string;
  private readonly onEvent?: (event: RuntimeEventExt) => void;
  private sessionTornDown = false;
  /** 串行化协调链，防止并发操作导致 SDK 和快照写入交错 */
  private reconcileChain: Promise<unknown> = Promise.resolve();
  /** 当 PreToolUse hook 注入 steer 时设置，用于在下一个 assistant message_start 时发射 steer-boundary */
  private steerBoundaryPending: AgentRuntimeUserInput[] | undefined;
  /** 滚动状态：none / rolling / roll-complete */
  private rollState: 'none' | 'rolling' | 'roll-complete' = 'none';
  /** 滚动期间缓冲的 steer 输入 */
  private rollBuffer: AgentRuntimeUserInput[] = [];
  /** approval 发射器（绑定到 eventQueue） */
  private approvalEmitter: { emit: (chunk: UIMessageChunk) => void } | null =
    null;

  constructor(sessionId: string, onEvent?: (event: RuntimeEventExt) => void) {
    this.sessionId = sessionId;
    this.onEvent = onEvent;
  }

  // info 获取当前 query 实例
  getQuery(): Query | null {
    return this.queryInstance;
  }

  // info 获取当前 AbortController
  getAbortController(): AbortController | null {
    return this.abortController;
  }

  // info 获取最近一次连接配置事实
  getLastConfigFacts(): ConnectionConfigFacts | null {
    return this.lastConnectionConfigFacts;
  }

  // info 创建新连接
  // info 创建 AbortController 并桥接外部中止信号
  // info 调用 SDK query() 创建异步迭代器
  async connect(
    sdkOptions: Options,
    externalAbortSignal?: AbortSignal,
  ): Promise<void> {
    // info 创建 AbortController 并桥接外部信号
    this.abortController = new AbortController();
    if (externalAbortSignal) {
      if (externalAbortSignal.aborted) {
        this.abortController.abort();
      } else {
        const onExternalAbort = (): void => {
          this.abortController?.abort();
        };
        externalAbortSignal.addEventListener('abort', onExternalAbort, {
          once: true,
        });
      }
    }

    // info 注入 abortController 到 SDK Options
    const optionsWithAbort: Options = {
      ...sdkOptions,
      abortController: this.abortController,
    };

    // info 创建新的 query 实例，使用 sdkInputQueue 作为异步输入源
    this.queryInstance = query({
      prompt: this.sdkInputQueue,
      options: optionsWithAbort,
    });

    // info 记录连接配置事实
    this.lastConnectionConfigFacts = deriveConnectionConfig(sdkOptions);
    // info 记录工具策略事实
    this.lastToolPolicyFacts = deriveToolPolicyFacts(sdkOptions);

    // info 绑定审批发射器
    this.bindApprovalEmitter();

    logger.info('[ClaudeCodeRuntimeConnection] 连接已创建', {
      sessionId: this.sessionId,
      cwd: sdkOptions.cwd,
      model: sdkOptions.model,
    });
  }

  // info 使用预热实例（跳过 SDK query() 调用）
  useWarmInstance(warmInstance: Query, sdkOptions: Options): void {
    this.queryInstance = warmInstance;
    this.lastConnectionConfigFacts = deriveConnectionConfig(sdkOptions);
    this.lastToolPolicyFacts = deriveToolPolicyFacts(sdkOptions);

    logger.info('[ClaudeCodeRuntimeConnection] 使用预热实例', {
      sessionId: this.sessionId,
    });
  }

  // info 发送用户输入到运行时
  // info streaming 状态时暂存为 steer 消息，connected 状态时直接可用
  async send(input: AgentRuntimeUserInput): Promise<void> {
    logger.info('[ClaudeCodeRuntimeConnection] send 收到用户输入', {
      sessionId: this.sessionId,
      messageLength: input.message.length,
      isSystemReminder: input.systemReminder,
    });

    // info 将输入暂存到 SteerHolder 的 pending 队列
    // info 由 PreToolUse hooks 链中的 steerHook 在下次工具调用时注入
    const holder = getSteerHolder(this.sessionId);
    holder.pending.push(input);

    logger.info('[ClaudeCodeRuntimeConnection] 输入已暂存为 steer 消息', {
      sessionId: this.sessionId,
      pendingCount: holder.pending.length,
    });
  }

  // info 重定向当前运行中的轮次
  // info 将 mid-turn 用户消息注入到运行中的轮次而不中止当前轮次
  // info 返回 true 表示消息已暂存待注入（轮次活跃）
  // info 返回 false 表示没有活跃轮次
  redirect(input: AgentRuntimeUserInput): boolean {
    logger.info('[ClaudeCodeRuntimeConnection] redirect 收到用户输入', {
      sessionId: this.sessionId,
      messageLength: input.message.length,
    });

    // info 仅在 query 实例存在时支持 redirect
    if (!this.queryInstance) {
      logger.warn(
        '[ClaudeCodeRuntimeConnection] 无活跃 query 实例，不支持 redirect',
        {
          sessionId: this.sessionId,
        },
      );
      return false;
    }

    // info 将输入暂存到 SteerHolder 的 pending 队列
    const holder = getSteerHolder(this.sessionId);
    holder.pending.push(input);

    // info 滚动期间额外缓冲输入到 rollBuffer
    if (this.rollState === 'rolling') {
      this.rollBuffer.push(input);
      logger.info('[ClaudeCodeRuntimeConnection] 滚动期间缓冲 steer 输入', {
        sessionId: this.sessionId,
        rollBufferCount: this.rollBuffer.length,
      });
    }

    // info 标记 steer-boundary pending（等待 SDK message_start 时再发射）
    this.steerBoundaryPending = holder.pending.slice();

    logger.info(
      '[ClaudeCodeRuntimeConnection] redirect 消息已暂存，等待 SDK message_start',
      {
        sessionId: this.sessionId,
        pendingCount: holder.pending.length,
      },
    );

    return true;
  }

  // info 检查是否有待处理的 steer-boundary
  // 当 PreToolUse hook 注入了 steer 后，等待 SDK message_start 时再发射边界事件
  isSteerBoundaryPending(): boolean {
    return (
      this.steerBoundaryPending !== undefined &&
      this.steerBoundaryPending.length > 0
    );
  }

  // info 发射 steer-boundary 事件并清除 pending 状态
  // 在 SDK 的 message_start（parent_tool_use_id == null）到达时调用
  emitSteerBoundary(): void {
    if (this.steerBoundaryPending && this.steerBoundaryPending.length > 0) {
      this.emitEvent({
        type: 'steer-boundary',
        data: {
          sessionId: this.sessionId,
          inputs: this.steerBoundaryPending,
          pendingCount: this.steerBoundaryPending.length,
        },
      } as RuntimeEventExt);
      this.steerBoundaryPending = undefined;
    }
  }

  // info 热更新权限模式和工具策略（串行化协调）
  // info 使用 reconcileChain 防止并发操作导致状态不一致
  // info 工具策略事实（ToolPolicyFacts）通过 setPermissionMode 热应用
  // info 返回协调结果状态码
  async reconcile(
    permissionMode: string,
    options?: {
      toolPolicyRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
      sdkOptions?: Options;
    },
  ): Promise<'current' | 'patched' | 'rebuild' | 'invalid' | 'failed'> {
    // info 串行化执行：通过 reconcileChain 链式调用，确保并发操作不会交错
    const run = this.reconcileChain.then(
      () => this.reconcileOnce(permissionMode, options),
      () => this.reconcileOnce(permissionMode, options),
    );
    this.reconcileChain = run.catch(() => undefined);
    return run;
  }

  // info 单次协调逻辑（实际执行）
  // info 包含 SHA-256 签名比较和工具策略热更新
  // info 返回协调结果状态码
  private async reconcileOnce(
    permissionMode: string,
    options?: {
      toolPolicyRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
      sdkOptions?: Options;
    },
  ): Promise<'current' | 'patched' | 'rebuild' | 'invalid' | 'failed'> {
    if (!this.queryInstance) {
      logger.warn('[ClaudeCodeRuntimeConnection] 未连接，跳过 reconcile');
      return 'rebuild';
    }

    let patched = false;

    try {
      // info 检查工具策略事实是否发生变化
      if (options?.sdkOptions) {
        const newPolicyFacts = deriveToolPolicyFacts(options.sdkOptions);
        if (
          !this.lastToolPolicyFacts ||
          !toolPolicyFactsEqual(this.lastToolPolicyFacts, newPolicyFacts)
        ) {
          // info 权限模式变化时通过 SDK Query setPermissionMode 热更新
          if (
            !this.lastToolPolicyFacts ||
            this.lastToolPolicyFacts.permissionMode !==
              newPolicyFacts.permissionMode
          ) {
            logger.info(
              '[ClaudeCodeRuntimeConnection] 权限模式已变更，通过 setPermissionMode 热更新',
              {
                sessionId: this.sessionId,
                oldMode: this.lastToolPolicyFacts?.permissionMode,
                newMode: newPolicyFacts.permissionMode,
              },
            );
            try {
              await this.queryInstance.setPermissionMode(
                permissionMode as Parameters<Query['setPermissionMode']>[0],
              );
            } catch (error) {
              logger.error(
                '[ClaudeCodeRuntimeConnection] setPermissionMode 失败',
                {
                  sessionId: this.sessionId,
                  error,
                },
              );
              return 'failed';
            }
          }
          this.lastToolPolicyFacts = newPolicyFacts;
          patched = true;
        }
      } else {
        if (
          !this.lastToolPolicyFacts ||
          this.lastToolPolicyFacts.permissionMode !== permissionMode
        ) {
          logger.info(
            '[ClaudeCodeRuntimeConnection] 通过 setPermissionMode 热更新权限模式',
            {
              sessionId: this.sessionId,
              permissionMode,
            },
          );
          try {
            await this.queryInstance.setPermissionMode(
              permissionMode as Parameters<Query['setPermissionMode']>[0],
            );
          } catch (error) {
            logger.error(
              '[ClaudeCodeRuntimeConnection] setPermissionMode 失败',
              {
                sessionId: this.sessionId,
                error,
              },
            );
            return 'failed';
          }
          this.lastToolPolicyFacts = {
            permissionMode,
            disabledTools: options?.disabledTools ?? [],
            mcps: [],
          };
          patched = true;
        }
      }

      // info 检查连接配置是否发生变化（SHA-256 签名比较）
      if (options?.sdkOptions) {
        const newFacts = deriveConnectionConfig(options.sdkOptions);
        if (
          hasConnectionConfigChanged(this.lastConnectionConfigFacts, newFacts)
        ) {
          logConnectionConfigChange(this.lastConnectionConfigFacts, newFacts);
          this.lastConnectionConfigFacts = newFacts;
          logger.info(
            '[ClaudeCodeRuntimeConnection] 连接配置已变更，返回 rebuild',
            {
              sessionId: this.sessionId,
              oldSig: this.lastConnectionConfigFacts
                ? rebuildSignature(this.lastConnectionConfigFacts)
                : 'none',
              newSig: rebuildSignature(newFacts),
            },
          );
          return 'rebuild';
        }
      }

      // info 记录工具策略规则变更（下次连接生效）
      if (options?.toolPolicyRules) {
        logger.info(
          '[ClaudeCodeRuntimeConnection] 工具策略规则已更新（下次连接生效）',
          {
            sessionId: this.sessionId,
            ruleCount: options.toolPolicyRules.length,
          },
        );
      }
      // info 记录禁用工具列表变更（下次连接生效）
      if (options?.disabledTools) {
        logger.info(
          '[ClaudeCodeRuntimeConnection] 禁用工具列表已更新（下次连接生效）',
          {
            sessionId: this.sessionId,
            disabledCount: options.disabledTools.length,
          },
        );
      }

      // info 返回协调结果
      return patched ? 'patched' : 'current';
    } catch (error) {
      logger.error('[ClaudeCodeRuntimeConnection] 协调失败', {
        sessionId: this.sessionId,
        permissionMode,
        error,
      });
      return 'failed';
    }
  }

  // info 中止当前查询
  // info 双通道中止：AbortController 中止 HTTP 请求 + query.return() 中止迭代器
  abortQuery(): void {
    // info 通道 1: AbortController 中止 SDK 内部 HTTP 请求
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    // info 通道 2: 异步迭代器 return() 中止查询循环
    if (this.queryInstance) {
      try {
        this.queryInstance.return?.();
      } catch {
        // info 忽略中止异常
      }
    }
  }

  // info 销毁连接，释放所有资源
  destroy(): void {
    // info 关闭 SDK 输入队列
    this.sdkInputQueue.close();
    this.abortQuery();
    this.queryInstance = null;
    this.abortController = null;
    this.lastConnectionConfigFacts = null;
    this.lastToolPolicyFacts = null;
    this.steerBoundaryPending = undefined;
    this.resetRollState();
    // info 一次性清理所有会话级资源
    this.teardownSession();
    // info 关闭事件队列
    this.eventQueue.close();
    // info 清理审批发射器
    this.approvalEmitter = null;
    logger.info('[ClaudeCodeRuntimeConnection] 连接已销毁', {
      sessionId: this.sessionId,
    });
  }

  // info 获取上下文使用情况
  // info 委托给 SDK Query 的 getContextUsage 方法
  async getContextUsage(): Promise<Record<string, unknown> | null> {
    if (!this.queryInstance) return null;
    try {
      return await this.queryInstance.getContextUsage();
    } catch (error) {
      logger.warn('[ClaudeCodeRuntimeConnection] getContextUsage 失败', {
        sessionId: this.sessionId,
        error,
      });
      return null;
    }
  }

  // info 获取支持的命令列表
  // info 委托给 SDK Query 的 supportedCommands 方法
  async getSupportedCommands(): Promise<string[] | null> {
    if (!this.queryInstance) return null;
    try {
      return (await this.queryInstance.supportedCommands()) as unknown as string[];
    } catch (error) {
      logger.warn('[ClaudeCodeRuntimeConnection] getSupportedCommands 失败', {
        sessionId: this.sessionId,
        error,
      });
      return null;
    }
  }

  // info 处理系统控制消息（compaction 事件）
  // info 识别 compacting 状态、compact_result 和 compact_boundary 消息
  // info 返回 true 表示消息已处理，false 表示需要继续传递
  handleSystemControlMessage(message: Record<string, unknown>): boolean {
    // info subtype 必须为 'status' 或 'compact_boundary'
    if (message.subtype === 'status') {
      if (message.status === 'compacting') {
        this.emitEvent({
          type: 'compaction-start',
          data: { sessionId: this.sessionId },
        } as RuntimeEventExt);
        return true;
      }
      if (message.compact_result === 'failed' || message.compact_error) {
        this.emitEvent({
          type: 'compaction-error',
          data: {
            error: (message.compact_error as string) ?? 'Compaction failed',
          },
        } as RuntimeEventExt);
        return true;
      }
      if (message.compact_result === 'success') {
        this.emitEvent({
          type: 'compaction-complete',
          data: { sessionId: this.sessionId },
        } as RuntimeEventExt);
        return true;
      }
      return true;
    }

    if (message.subtype === 'compact_boundary') {
      const metadata = message.compact_metadata as
        Record<string, unknown> | undefined;
      const anchor = {
        trigger: (metadata?.trigger as string) ?? 'auto',
        completedAt: new Date().toISOString(),
        preTokens: metadata?.pre_tokens as number | undefined,
        postTokens: metadata?.post_tokens as number | undefined,
        durationMs: metadata?.duration_ms as number | undefined,
      };
      this.emitEvent({
        type: 'compaction-complete',
        data: { sessionId: this.sessionId, anchor },
      } as RuntimeEventExt);
      return true;
    }

    return false;
  }

  // info 一次性清理所有会话级资源
  // info 保证只执行一次，防止重复清理
  private teardownSession(): void {
    if (this.sessionTornDown) return;
    this.sessionTornDown = true;
    // info 清理挂起的审批
    try {
      toolApprovalRegistry.abort(this.sessionId, 'session-torn-down');
    } catch {
      // info 忽略清理异常
    }
    logger.info('[ClaudeCodeRuntimeConnection] 会话级资源已清理', {
      sessionId: this.sessionId,
    });
  }

  // info 发射运行时事件
  private emitEvent(event: RuntimeEventExt): void {
    if (this.onEvent) {
      try {
        this.onEvent(event);
      } catch (error) {
        logger.error('[ClaudeCodeRuntimeConnection] 事件回调异常', {
          sessionId: this.sessionId,
          eventType: event.type,
          error,
        });
      }
    }
  }

  // info 开始滚动（steer 注入后触发）
  startRolling(): void {
    this.rollState = 'rolling';
    logger.info('[ClaudeCodeRuntimeConnection] 开始滚动 (A1a)', {
      sessionId: this.sessionId,
    });
  }

  // info 完成滚动（A2 轮）
  completeRolling(): void {
    this.rollState = 'roll-complete';
    logger.info('[ClaudeCodeRuntimeConnection] 滚动完成 (A2)', {
      sessionId: this.sessionId,
      rollBufferCount: this.rollBuffer.length,
    });
    // info 处理缓冲的 steer 输入
    if (this.rollBuffer.length > 0) {
      this.emitEvent({
        type: 'steer-undelivered',
        data: {
          sessionId: this.sessionId,
          undeliveredCount: this.rollBuffer.length,
          rollBuffer: this.rollBuffer,
        },
      } as RuntimeEventExt);
      this.rollBuffer = [];
    }
  }

  // info 检查是否正在滚动
  isRolling(): boolean {
    return this.rollState === 'rolling';
  }

  // info 获取滚动状态
  getRollState(): 'none' | 'rolling' | 'roll-complete' {
    return this.rollState;
  }

  // info 重置滚动状态
  resetRollState(): void {
    this.rollState = 'none';
    this.rollBuffer = [];
  }

  // info 绑定审批发射器到事件队列
  // info 将 tool approval 审批 chunk 推送到事件队列，确保渲染侧能收到审批状态
  bindApprovalEmitter(): void {
    if (this.approvalEmitter) return; // 防止重复绑定

    this.approvalEmitter = {
      emit: (chunk: UIMessageChunk) => {
        // 将审批 chunk 包装为 runtime 事件，推送到事件队列
        this.eventQueue.push({
          type: 'chunk',
          data: chunk,
          sessionId: this.sessionId,
        } as RuntimeEventExt);
      },
    };

    // 注册到 ToolApprovalRegistry
    // 当 tool 审批决策产生时，通过此 emitter 推送到渲染侧
    logger.info('[ClaudeCodeRuntimeConnection] 已绑定审批发射器', {
      sessionId: this.sessionId,
    });
  }
}

// info Claude Agent SDK 运行时驱动类
// info 核心运行时，驱动 SDK query() 异步迭代器
// info 管理连接生命周期：connect() / runQueryLoop() / disconnect()
// info 实现 AgentSessionRuntimeDriver 接口
export class ClaudeCodeRuntimeDriver {
  // info 运行时类型标识
  readonly type = 'claude-code';
  // info 运行时能力列表
  readonly capabilities = ['agent-session'] as const;

  private readonly options: RuntimeDriverOptions;
  private readonly streamAdapter: ClaudeCodeStreamAdapter;
  private readonly warmQueryManager: ClaudeCodeWarmQueryManager;
  private readonly connection: ClaudeCodeRuntimeConnection;
  private state: RuntimeState = 'idle';
  private sessionId: string;
  private resumeToken: string | undefined;
  private adapter: ClaudeCodeStreamAdapter | null = null;

  constructor(options: RuntimeDriverOptions) {
    this.options = options;
    this.sessionId = options.sessionId;
    this.streamAdapter = new ClaudeCodeStreamAdapter({
      sessionId: options.sessionId,
    });
    this.adapter = this.streamAdapter;
    this.warmQueryManager = new ClaudeCodeWarmQueryManager({
      idleTtlMs: 300_000,
      maxPoolSize: 5,
    });
    this.connection = new ClaudeCodeRuntimeConnection(
      options.sessionId,
      options.onEvent,
    );
  }

  // info 获取当前状态
  getState(): RuntimeState {
    return this.state;
  }

  // info 获取会话 ID
  getSessionId(): string {
    return this.sessionId;
  }

  // info 验证会话数据是否有效
  // info 检查 agentId 和 cwd 是否存在，确保连接前配置完整
  async validateSession(sessionData: {
    agentId: string;
    cwd?: string;
  }): Promise<{ valid: boolean; error?: string }> {
    // info 检查 agentId 是否为空
    if (!sessionData.agentId) {
      return { valid: false, error: '缺少 agentId' };
    }
    // info 检查工作目录是否为空
    if (!sessionData.cwd) {
      return { valid: false, error: '缺少工作目录 cwd' };
    }
    return { valid: true };
  }

  // info 列出运行时支持的可用工具
  // info 返回工具名称和描述列表，供外部调用方选择合适的工具
  async listAvailableTools(): Promise<
    Array<{ name: string; description: string }>
  > {
    // info 当前返回空列表，由具体集成方根据实际工具集填充
    return [];
  }

  // info 连接：创建 SDK query 实例
  // info 优先尝试从预热池消费
  async connect(sdkOptions: Options): Promise<void> {
    if (this.state === 'connected' || this.state === 'streaming') {
      logger.warn('[ClaudeCodeRuntimeDriver] 已在连接状态，跳过重复连接');
      return;
    }

    this.setState('connected');

    try {
      // info 尝试从预热池消费
      const warmSignature = createClaudeCodeWarmQuerySignature(sdkOptions);
      const warmInstance = this.warmQueryManager.consume(warmSignature);

      if (warmInstance) {
        // info 使用预热实例
        this.connection.useWarmInstance(warmInstance, sdkOptions);
        logger.info('[ClaudeCodeRuntimeDriver] 使用预热实例成功', {
          sessionId: this.sessionId,
          warmSignature,
        });
      } else {
        // info 注入 OTLP trace 环境变量（开发模式启用时）
        const traceEnv = await this.prepareTraceEnv();
        if (traceEnv && Object.keys(traceEnv).length > 0) {
          sdkOptions = {
            ...sdkOptions,
            env: {
              ...((sdkOptions.env as Record<string, string>) || {}),
              ...traceEnv,
            },
          };
          logger.info('[ClaudeCodeRuntimeDriver] 已注入 OTLP trace 环境变量', {
            sessionId: this.sessionId,
            vars: Object.keys(traceEnv),
          });
        }

        // info 创建新连接
        await this.connection.connect(sdkOptions, this.options.abortSignal);
        logger.info('[ClaudeCodeRuntimeDriver] 连接成功（新实例）', {
          sessionId: this.sessionId,
        });
      }
    } catch (error) {
      this.setState('error');
      logger.error('[ClaudeCodeRuntimeDriver] 连接失败', {
        sessionId: this.sessionId,
        error,
      });
      throw error;
    }
  }

  // info 运行查询循环：异步迭代 query() 结果
  async runQueryLoop(): Promise<void> {
    const queryInstance = this.connection.getQuery();
    if (!queryInstance) {
      throw new Error('未连接，请先调用 connect()');
    }

    if (this.state !== 'connected') {
      throw new Error(`当前状态不允许运行查询: ${this.state}`);
    }

    this.setState('streaming');

    try {
      for await (const message of queryInstance) {
        // info 检查是否有待处理的 steer-boundary 事件
        // 在 SDK 的 message_start（parent_tool_use_id == null）到达时发射
        // 确保 steer-boundary 在 adapter 处理消息之前发出，让 A1a 轮次正确关闭
        const msgRecord = message as unknown as Record<string, unknown>;
        if (this.connection.isSteerBoundaryPending()) {
          // 检测是否是 assistant message_start（parent_tool_use_id == null 表示新消息，不是 tool_use 的延续）
          if (
            message.type === 'assistant' ||
            msgRecord.type === 'message_start'
          ) {
            const parentToolUseId =
              (msgRecord.parent_tool_use_id as string | null) ?? null;
            if (parentToolUseId === null) {
              // 发射 steer-boundary 事件
              this.connection.emitSteerBoundary();
            }
          }
        }

        // info 通过流式适配器转换消息并分发
        this.streamAdapter.processMessage(message, (chunk: UIMessageChunk) => {
          // info 检测压缩事件并发射运行时事件
          this.detectCompactionEvents(chunk);
          this.options.onChunk(chunk);
        });

        // info 检查是否收到 result 消息（表示查询结束）
        if (message.type === 'result') {
          logger.info('[ClaudeCodeRuntimeDriver] 查询结束', {
            sessionId: this.sessionId,
            subtype: message.subtype,
          });

          // info 提取 resume token（用于后续会话恢复）
          const msgRecord = message as unknown as Record<string, unknown>;
          if (
            msgRecord &&
            typeof msgRecord === 'object' &&
            'resume' in msgRecord
          ) {
            this.resumeToken = msgRecord.resume as string;
            logger.info('[ClaudeCodeRuntimeDriver] 已提取 resume token', {
              sessionId: this.sessionId,
              tokenLength: this.resumeToken?.length,
            });
          }

          break;
        }
      }

      // info 正常完成
      this.handleUndeliveredSteer();
      this.setState('idle');
      if (this.options.onDone) {
        this.options.onDone();
      }
    } catch (error) {
      // info 尝试截断错误恢复
      const truncationHandled = this.streamAdapter.handleTruncationError(
        error,
        (chunk: UIMessageChunk) => {
          this.options.onChunk(chunk);
        },
      );

      if (!truncationHandled) {
        this.setState('error');
        logger.error('[ClaudeCodeRuntimeDriver] 查询循环异常', {
          sessionId: this.sessionId,
          error,
        });

        if (this.options.onError) {
          this.options.onError(
            error instanceof Error ? error : new Error(String(error)),
          );
        }
      } else {
        // info 截断恢复成功，回到 idle 状态
        this.handleUndeliveredSteer();
        this.setState('idle');
        if (this.options.onDone) {
          this.options.onDone();
        }
      }
    }
  }

  // info 断开连接：清理资源
  async disconnect(): Promise<void> {
    logger.info('[ClaudeCodeRuntimeDriver] 正在断开连接', {
      sessionId: this.sessionId,
    });

    // info 销毁连接（中止 query + 清理资源）
    this.connection.destroy();

    // info 清理流适配器
    this.streamAdapter.reset();

    // info 清理挂起的审批
    toolApprovalRegistry.abort(this.sessionId, 'driver-disconnected');

    // info 清理 SteerHolder
    removeSteerHolder(this.sessionId);

    this.setState('disconnected');

    logger.info('[ClaudeCodeRuntimeDriver] 已断开连接', {
      sessionId: this.sessionId,
    });
  }

  // info 热更新权限模式和工具策略
  // info 返回协调结果状态码：
  // info   'current'  - 当前配置已是最新，无需变更
  // info   'patched'  - 已应用热补丁（权限模式/工具策略）
  // info   'rebuild'  - 需要重建连接（配置签名变更）
  // info   'invalid'  - 配置无效（agent/session/model 已删除）
  // info   'failed'   - 热补丁执行失败
  async reconcile(
    permissionMode: string,
    options?: {
      toolPolicyRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
      sdkOptions?: Options;
    },
  ): Promise<'current' | 'patched' | 'rebuild' | 'invalid' | 'failed'> {
    return this.connection.reconcile(permissionMode, options);
  }

  // info 预热查询机制
  async warmQuery(sdkOptions: Options): Promise<void> {
    if (this.state === 'connected' || this.state === 'streaming') {
      logger.info('[ClaudeCodeRuntimeDriver] 已有活跃连接，跳过预热');
      return;
    }

    try {
      logger.info('[ClaudeCodeRuntimeDriver] 正在预热查询', {
        sessionId: this.sessionId,
      });

      // info 生成预热签名并注册到预热管理器
      const warmSignature = createClaudeCodeWarmQuerySignature(sdkOptions);
      const strippedOptions = stripWarmQueryOptions(sdkOptions);

      await this.warmQueryManager.prewarm({
        sdkOptionsSignature: warmSignature,
        sdkOptions: strippedOptions,
      });

      logger.info('[ClaudeCodeRuntimeDriver] 预热完成', {
        sessionId: this.sessionId,
        warmSignature,
      });
    } catch (error) {
      logger.warn('[ClaudeCodeRuntimeDriver] 预热失败，将在实际查询时重试', {
        sessionId: this.sessionId,
        error,
      });
    }
  }

  // info 中止当前查询
  // info 委托给内部连接类执行双通道中止
  abortQuery(): void {
    this.connection.abortQuery();
  }

  // info 更新运行时回调
  // info 支持在驱动运行中替换 chunk/done/error 回调
  updateCallbacks(callbacks: {
    onChunk: ChunkCallback;
    onDone?: () => void;
    onError?: (error: Error) => void;
  }): void {
    this.options.onChunk = callbacks.onChunk;
    if (callbacks.onDone) {
      this.options.onDone = callbacks.onDone;
    }
    if (callbacks.onError) {
      this.options.onError = callbacks.onError;
    }
    // info 同步更新 adapter 的 chunk 回调
    if (this.adapter) {
      this.adapter.updateChunkCallback(callbacks.onChunk);
    }
    logger.info('[ClaudeCodeRuntimeDriver] 回调已更新', {
      sessionId: this.sessionId,
    });
  }

  // info 获取 resume token
  // info 从最近的 result 消息中提取 resume token，用于后续会话恢复
  getResumeToken(): string | undefined {
    return this.resumeToken;
  }

  // info 发送用户输入到运行时
  // info streaming 状态时暂存为 steer 消息，connected 状态时直接可用
  async send(input: AgentRuntimeUserInput): Promise<void> {
    logger.info('[ClaudeCodeRuntimeDriver] send 收到用户输入', {
      sessionId: this.sessionId,
      state: this.state,
      messageLength: input.message.length,
      isSystemReminder: input.systemReminder,
    });

    if (this.state === 'streaming') {
      // info 委托给内部连接类处理
      await this.connection.send(input);
      return;
    }

    if (this.state === 'connected') {
      logger.info('[ClaudeCodeRuntimeDriver] 在 connected 状态下发送输入', {
        sessionId: this.sessionId,
      });
      return;
    }

    // info 其他状态（idle/error/disconnected），记录警告
    logger.warn('[ClaudeCodeRuntimeDriver] 当前状态不支持 send', {
      sessionId: this.sessionId,
      state: this.state,
    });
  }

  // info 获取上下文使用情况
  // info 委托给内部连接类的 getContextUsage 方法
  async getContextUsage(): Promise<Record<string, unknown> | null> {
    return this.connection.getContextUsage();
  }

  // info 获取支持的命令列表
  // info 委托给内部连接类的 getSupportedCommands 方法
  async getSupportedCommands(): Promise<string[] | null> {
    return this.connection.getSupportedCommands();
  }

  // info 会话空闲时触发预热
  // info 当会话进入空闲状态时，自动触发预热查询以减少下次连接的延迟
  // info 预热签名+凭证指纹确保预热实例匹配
  onSessionIdle(sdkOptions?: Options): void {
    if (this.state === 'idle' && sdkOptions) {
      logger.info('[ClaudeCodeRuntimeDriver] 会话空闲，触发预热', {
        sessionId: this.sessionId,
      });
      // info 委托给预热管理器执行预热
      this.warmQueryManager
        .prewarmAgentSession(this.sessionId, sdkOptions)
        .catch((error) => {
          logger.warn('[ClaudeCodeRuntimeDriver] 会话空闲预热失败', {
            sessionId: this.sessionId,
            error,
          });
        });
    }
  }

  // info 扫描会话文件并清理孤儿会话资源
  // info 在扫描前先关闭死会话的预热实例，确保文件清理安全
  // info 委托给 sweepClaudeSessionFiles 执行实际的文件清理
  async sweepSessionFiles(liveSessionIds: Set<string>): Promise<number> {
    // info 先关闭死会话的预热实例
    for (const sessionId of this.warmQueryManager.getWarmAgentSessionIds()) {
      if (!liveSessionIds.has(sessionId)) {
        this.warmQueryManager.closeAgentSessionWarm(sessionId);
        logger.info('[ClaudeCodeRuntimeDriver] 已关闭死会话预热实例', {
          sessionId,
        });
      }
    }

    // info 构建活跃会话索引，委托给 sweepClaudeSessionFiles 执行实际清理
    try {
      const liveIndex: AgentSessionLiveIndex = {
        isSessionLive: (sessionId: string) => liveSessionIds.has(sessionId),
        isResumeTokenLive: () => false,
      };
      const configRoot = process.env.CLAUDE_CONFIG_DIR || '';
      if (configRoot) {
        const cleaned = await sweepClaudeSessionFiles(configRoot, {
          liveIndex,
        });
        if (cleaned > 0) {
          logger.info('[ClaudeCodeRuntimeDriver] 会话文件清理完成', {
            cleaned,
          });
        }
        return cleaned;
      }
    } catch (error) {
      logger.warn('[ClaudeCodeRuntimeDriver] 会话文件清理失败', {
        sessionId: this.sessionId,
        error,
      });
    }

    // info 返回被清理的预热实例数量（降级方案）
    return Promise.resolve(
      this.warmQueryManager.getWarmAgentSessionIds().length,
    );
  }

  // info 重定向当前运行中的轮次
  // info 委托给内部连接类处理
  redirect(input: AgentRuntimeUserInput): boolean {
    logger.info('[ClaudeCodeRuntimeDriver] redirect 收到用户输入', {
      sessionId: this.sessionId,
      state: this.state,
      messageLength: input.message.length,
    });

    // info 仅在 streaming 状态下支持 redirect
    if (this.state !== 'streaming') {
      logger.warn('[ClaudeCodeRuntimeDriver] 当前状态不支持 redirect', {
        sessionId: this.sessionId,
        state: this.state,
      });
      return false;
    }

    return this.connection.redirect(input);
  }

  // info 开始滚动（steer 注入后触发）
  // info 委托给内部连接类的滚动管理
  startRolling(): void {
    this.connection.startRolling();
  }

  // info 完成滚动（A2 轮）
  // info 委托给内部连接类的滚动管理
  completeRolling(): void {
    this.connection.completeRolling();
  }

  // info 检查是否正在滚动
  // info 委托给内部连接类的滚动管理
  isRolling(): boolean {
    return this.connection.isRolling();
  }

  // info 获取滚动状态
  // info 委托给内部连接类的滚动管理
  getRollState(): 'none' | 'rolling' | 'roll-complete' {
    return this.connection.getRollState();
  }

  // info 检查是否有未送达的 steer 消息并在轮次结束时处理
  private handleUndeliveredSteer(): void {
    const holder = getSteerHolder(this.sessionId);
    if (holder.pending.length > 0) {
      const undelivered = holder.pending.slice();
      holder.pending = [];

      logger.warn('[ClaudeCodeRuntimeDriver] 检测到未送达的 steer 消息', {
        sessionId: this.sessionId,
        undeliveredCount: undelivered.length,
      });

      // info 发射包含完整 inputs 数据的事件
      this.emitEvent({
        type: 'steer-undelivered',
        data: {
          sessionId: this.sessionId,
          undeliveredCount: undelivered.length,
          inputs: undelivered,
        },
      } as RuntimeEventExt);
    }
  }

  // info 将 AgentRuntimeUserInput 转换为 SDK 消息格式
  // info 用于将用户输入转换为 SDK query() 可接受的 SDKUserMessage 格式
  // info 如果是 system-reminder 消息，包装为 <steer_reminder> 标记
  private toSdkUserMessage(input: AgentRuntimeUserInput): SDKUserMessage {
    // info 构建消息内容，system-reminder 时添加 steer 标记
    const content = input.systemReminder
      ? `<steer_reminder>${input.message}</steer_reminder>`
      : input.message;

    return {
      type: 'user',
      message: { role: 'user', content },
      parent_tool_use_id: null,
      session_id: this.sessionId,
    };
  }

  // info 检测压缩事件并发射运行时事件
  // info 拦截 status chunk 中的 compaction 相关状态
  private detectCompactionEvents(chunk: UIMessageChunk): void {
    const statusChunk = chunk as unknown as {
      type: string;
      status?: string;
      data?: Record<string, unknown>;
    };
    if (statusChunk.type !== 'status' || !statusChunk.status) {
      return;
    }

    switch (statusChunk.status) {
      case 'compacting':
        logger.info('[ClaudeCodeRuntimeDriver] 检测到 compaction-start 事件', {
          sessionId: this.sessionId,
        });
        this.emitEvent({
          type: 'compaction-start',
          data: { sessionId: this.sessionId },
        } as RuntimeEventExt);
        break;

      case 'context-compacted':
      case 'compaction-complete':
        logger.info(
          '[ClaudeCodeRuntimeDriver] 检测到 compaction-complete 事件',
          {
            sessionId: this.sessionId,
            data: statusChunk.data,
          },
        );
        this.emitEvent({
          type: 'compaction-complete',
          data: {
            sessionId: this.sessionId,
            anchor: statusChunk.data,
          },
        } as RuntimeEventExt);
        break;

      case 'compaction-error':
        logger.warn('[ClaudeCodeRuntimeDriver] 检测到 compaction-error 事件', {
          sessionId: this.sessionId,
          error: statusChunk.data,
        });
        this.emitEvent({
          type: 'compaction-error',
          data: {
            sessionId: this.sessionId,
            error: statusChunk.data,
          },
        } as RuntimeEventExt);
        break;
    }
  }

  // info 发射运行时事件
  private emitEvent(event: RuntimeEventExt): void {
    if (this.options.onEvent) {
      try {
        this.options.onEvent(event);
      } catch (error) {
        logger.error('[ClaudeCodeRuntimeDriver] 事件回调异常', {
          sessionId: this.sessionId,
          eventType: event.type,
          error,
        });
      }
    }
  }

  // info 设置状态
  private setState(newState: RuntimeState): void {
    const oldState = this.state;
    this.state = newState;
    logger.info('[ClaudeCodeRuntimeDriver] 状态变更', {
      sessionId: this.sessionId,
      oldState,
      newState,
    });
  }

  // info 准备 OTLP trace 环境变量
  // info 尝试从 ClaudeCodeTraceBridgeService 获取 OTLP endpoint 地址
  // info 如果 trace bridge 服务已启动，返回 { OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_SERVICE_NAME, ... }
  // info 如果未启动，返回空对象
  private async prepareTraceEnv(): Promise<Record<string, string>> {
    try {
      // info 尝试动态导入 trace bridge 服务以避免循环依赖
      const { ClaudeCodeTraceBridgeService } =
        await import('../../runtime/observability/ClaudeCodeTraceBridgeService');
      // info 检查是否已有启动的实例
      const instance = ClaudeCodeTraceBridgeService.getInstance();
      if (instance && instance.isRunning()) {
        const port = instance.getPort();
        if (port) {
          const endpoint = `http://127.0.0.1:${port}`;
          logger.info(
            '[ClaudeCodeRuntimeDriver] 已检测到运行中的 trace bridge 服务',
            {
              sessionId: this.sessionId,
              endpoint,
            },
          );
          return {
            OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
            OTEL_SERVICE_NAME: `claude-code-session-${this.sessionId.slice(0, 8)}`,
            OTEL_TRACES_EXPORTER: 'otlp',
            OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
          };
        }
      }
    } catch {
      // info trace bridge 未初始化，安静跳过
    }
    return {};
  }

  // info 从 SDK Options 提取提示词字符串
  private buildPrompt(sdkOptions: Options): string {
    const sp = sdkOptions.systemPrompt;
    if (!sp) {
      return '请开始 Plan 模式分析';
    }
    if (typeof sp === 'string') {
      return sp;
    }
    if (Array.isArray(sp)) {
      return sp.join('\n');
    }
    // info { type: 'preset', preset: 'claude_code', append?: string }
    return (sp as { append?: string }).append ?? '请开始 Plan 模式分析';
  }
}

// info 多模态内容块类型（兼容 SDK 的 ContentBlockParam 格式）
export interface MultimodalContentBlock {
  // info 文本块
  type: 'text';
  text: string;
}

// info 图片内容块
export interface ImageContentBlock {
  type: 'image';
  // info 图片来源类型
  source: {
    type: 'base64';
    media_type: string;
    data: string;
  };
}

// info 文件附件块（文本提取内容）
export interface FileAttachmentBlock {
  type: 'text';
  text: string;
}

// info 用户输入部件（多模态消息的组成部分）
export interface UserInputPart {
  // info 部件类型
  type: 'text' | 'image';
  // info 文本内容（type=text 时）
  text?: string;
  // info 图片 MIME 类型（type=image 时）
  mediaType?: string;
  // info 图片 base64 数据（type=image 时）
  base64Data?: string;
  // info 文件路径（type=image 时可选）
  filePath?: string;
}

// info 判断部件是否为 Claude 支持的图片类型
function canBeClaudeImage(part: UserInputPart): boolean {
  if (part.type !== 'image' || !part.mediaType) {
    return false;
  }
  // info Claude 支持的图片格式
  return ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(
    part.mediaType,
  );
}

// info 将 MIME 类型映射为 Claude API 的 media_type
function toClaudeImageMediaType(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  // info 标准化 MIME 类型
  const normalized = value.toLowerCase();
  const supported = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  return supported.includes(normalized) ? normalized : undefined;
}

// info 将用户输入部件列表转换为 SDK ContentBlock 格式
// info 文本部件直接传递，图片部件转换为 image content block
export function materializeUserContent(
  parts: UserInputPart[],
): string | Array<Record<string, unknown>> {
  if (!parts || parts.length === 0) {
    return '';
  }

  // info 如果只有纯文本部件，直接返回字符串（性能优化）
  const allText = parts.every((p) => p.type === 'text');
  if (allText) {
    return parts.map((p) => p.text ?? '').join('\n');
  }

  // info 混合内容：构建 content block 数组
  const blocks: Array<Record<string, unknown>> = [];

  for (const part of parts) {
    if (part.type === 'text' && part.text) {
      blocks.push({ type: 'text', text: part.text });
    } else if (canBeClaudeImage(part) && part.base64Data) {
      const mediaType = toClaudeImageMediaType(part.mediaType);
      if (mediaType) {
        blocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: mediaType,
            data: part.base64Data,
          },
        });
      }
    }
  }

  return blocks;
}
