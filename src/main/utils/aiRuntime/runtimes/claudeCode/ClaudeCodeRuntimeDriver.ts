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
  type UserInputPart,
} from './types';
import { wrapSteerReminder } from './steerReminder';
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
import { resolveModelCapabilities } from '../../core/modelCapabilities';
import { toolPolicySnapshotManager } from './agentTools';
import { fileURLToPath } from 'node:url';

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
// info 由 ClaudeCodeRuntimeDriver 内部使用，也导出供测试直接验证
export class ClaudeCodeRuntimeConnection {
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

    // info 绑定 SteerHolder 的 onInjected 回调
    // info 当 PreToolUse steerHook 注入 steer 消息时 arm steer-boundary 事件
    // info 下一个 top-level assistant message_start 会发射 steer-boundary（roll A1a + A2）
    this.bindSteerHook();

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

    // info 绑定 SteerHolder 的 onInjected 回调（预热实例也需要 arm steer-boundary）
    this.bindSteerHook();

    logger.info('[ClaudeCodeRuntimeConnection] 使用预热实例', {
      sessionId: this.sessionId,
    });
  }

  // info 发送用户输入到运行时
  // info 将用户消息转换为 SDKUserMessage 并推送到 sdkInputQueue
  // info SDK 的 query({prompt: sdkInputQueue}) 异步迭代器会消费此队列
  async send(input: AgentRuntimeUserInput): Promise<void> {
    logger.info('[ClaudeCodeRuntimeConnection] send 收到用户输入', {
      sessionId: this.sessionId,
      messageLength: input.message.length,
      isSystemReminder: input.systemReminder,
    });

    // info 转换为 SDK 用户消息并推送到 SDK 输入队列
    this.sdkInputQueue.push(this.toSdkUserMessage(input));

    logger.info('[ClaudeCodeRuntimeConnection] 输入已推送到 sdkInputQueue', {
      sessionId: this.sessionId,
    });
  }

  // info 将 AgentRuntimeUserInput 转换为 SDK 消息格式
  // info 如果是 system-reminder 消息，用 wrapSteerReminder 包装为 <system-reminder> 标签
  private toSdkUserMessage(input: AgentRuntimeUserInput): SDKUserMessage {
    // info 构建消息内容，system-reminder 时用 wrapSteerReminder 包装
    const content = input.systemReminder
      ? wrapSteerReminder(input.message)
      : input.message;

    return {
      type: 'user',
      message: { role: 'user', content },
      parent_tool_use_id: null,
      session_id: this.sessionId,
    };
  }

  // info 重定向当前运行中的轮次
  // info 将 mid-turn 用户消息注入到运行中的轮次而不中止当前轮次
  // info 返回 true 表示消息已暂存待注入（轮次活跃）
  // info 返回 false 表示没有活跃轮次，或消息携带附件无法通过 steer 注入
  redirect(input: AgentRuntimeUserInput): boolean {
    logger.info('[ClaudeCodeRuntimeConnection] redirect 收到用户输入', {
      sessionId: this.sessionId,
      messageLength: input.message.length,
      partsCount: input.parts?.length ?? 0,
    });

    // info 携带附件（图片、外部文件路径、第一方文件条目）时拒绝 redirect
    // info steer hook 只能注入纯文本，附件会在注入过程中丢失
    // info 拒绝后由上层将消息作为下一轮次的正常输入发送，确保附件完整到达模型
    if (hasRedirectAttachments(input)) {
      logger.warn(
        '[ClaudeCodeRuntimeConnection] redirect 消息携带附件，拒绝 steer 注入',
        {
          sessionId: this.sessionId,
          partsCount: input.parts?.length ?? 0,
        },
      );
      return false;
    }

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
    // info steer-boundary 的 arm 由 steerHolder.onInjected 回调负责：
    // info 当 PreToolUse steerHook 实际注入消息时才 arm，避免 redirect 后无工具调用时错误发射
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

    logger.info(
      '[ClaudeCodeRuntimeConnection] redirect 消息已暂存，等待 steerHook 注入',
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
          // info 同步会话级工具策略快照，保证后续 hook 查询拿到最新策略
          // info permissionMode 为 null 时回退到 'default'，避免类型不匹配
          try {
            const effectivePermissionMode =
              newPolicyFacts.permissionMode ?? 'default';
            toolPolicySnapshotManager.update(this.sessionId, {
              permissionMode: effectivePermissionMode,
              disabledTools: options.disabledTools,
            });
          } catch (snapshotError) {
            logger.warn(
              '[ClaudeCodeRuntimeConnection] 同步工具策略快照失败',
              {
                sessionId: this.sessionId,
                error: snapshotError,
              },
            );
          }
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
          // info 同步会话级工具策略快照（仅 permissionMode 路径）
          try {
            toolPolicySnapshotManager.setPermissionMode(
              this.sessionId,
              permissionMode,
            );
          } catch (snapshotError) {
            logger.warn(
              '[ClaudeCodeRuntimeConnection] 同步工具策略快照失败',
              {
                sessionId: this.sessionId,
                error: snapshotError,
              },
            );
          }
        }
      }

      // info 检查连接配置是否发生变化（双层签名比较）
      // info rebuild 签名变化才需要重建连接；live 策略变化已在上方热更新处理
      if (options?.sdkOptions) {
        const newFacts = deriveConnectionConfig(options.sdkOptions);
        const newPolicyFacts = deriveToolPolicyFacts(options.sdkOptions);
        const configChange = hasConnectionConfigChanged(
          this.lastConnectionConfigFacts,
          newFacts,
          this.lastToolPolicyFacts,
          newPolicyFacts,
        );
        if (configChange.requiresRebuild) {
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
    // info 清理 SteerHolder 的 onInjected 回调，避免闭包引用导致内存泄漏
    const holder = getSteerHolder(this.sessionId);
    holder.onInjected = undefined;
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
  // info 保证只执行一次，防止重复清理（sessionTornDown 标志位幂等）
  // info 公开给驱动在查询循环异常分支调用，避免资源泄漏
  teardownSession(): void {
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

  // info 关闭事件队列，释放消费者
  // info 用于查询循环异常后通知 runEventQueueLoop 消费者退出
  // info 幂等：内部 eventQueue.close 自带 closed 标志位
  closeEventQueue(): void {
    this.eventQueue.close();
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

  // info 获取事件队列的异步迭代器
  // info 暴露内部 eventQueue 给消费者（如驱动的 runEventQueueLoop）
  // info 审批 chunk 和其他连接层事件通过此队列到达消费者
  getEvents(): AsyncIterable<RuntimeEventExt> {
    return this.eventQueue;
  }

  // info 发射审批 chunk 到事件队列
  // info 供 canUseTool 回调在需要审批时调用，将审批状态推送到渲染侧
  // info 消费者（runEventQueueLoop）会将 chunk 转发到驱动的 onChunk 回调
  emitApprovalChunk(chunk: UIMessageChunk): void {
    this.eventQueue.push({
      type: 'chunk',
      data: chunk,
    } as RuntimeEventExt);
  }

  // info 绑定审批发射器到事件队列
  // info 将 tool approval 审批 chunk 推送到事件队列，确保渲染侧能收到审批状态
  bindApprovalEmitter(): void {
    if (this.approvalEmitter) return; // 防止重复绑定

    this.approvalEmitter = {
      emit: (chunk: UIMessageChunk) => {
        // info 通过统一的 emitApprovalChunk 方法推送审批 chunk
        this.emitApprovalChunk(chunk);
      },
    };

    // 注册到 ToolApprovalRegistry
    // 当 tool 审批决策产生时，通过此 emitter 推送到渲染侧
    logger.info('[ClaudeCodeRuntimeConnection] 已绑定审批发射器', {
      sessionId: this.sessionId,
    });
  }

  // info 绑定 SteerHolder 的 onInjected 回调
  // info 当 PreToolUse steerHook 注入 steer 消息时，接收注入的 inputs 并 arm steer-boundary
  // info runQueryLoop 会在下一个 top-level assistant message_start 时发射 steer-boundary 事件
  // info 仅在实际注入后才 arm，避免 redirect 后无工具调用时错误发射 steer-boundary
  bindSteerHook(): void {
    const holder = getSteerHolder(this.sessionId);

    // info 设置 onInjected 回调：接收本次注入的全部消息数组
    holder.onInjected = (inputs: AgentRuntimeUserInput[]) => {
      this.steerBoundaryPending = inputs;
    };

    logger.info('[ClaudeCodeRuntimeConnection] 已绑定 steerHolder.onInjected', {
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

      // info 启动事件队列消费循环（处理审批 chunk 等连接层事件）
      // info 将连接层 eventQueue 中的事件转发到 onChunk/onEvent 回调
      void this.runEventQueueLoop();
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
          // info 优先从 message.session_id 读取，回退到 resume 字段
          const resultRecord = message as unknown as Record<string, unknown>;
          const extractedToken = this.extractResumeToken(resultRecord);
          if (extractedToken) {
            this.resumeToken = extractedToken;
            logger.info('[ClaudeCodeRuntimeDriver] 已提取 resume token', {
              sessionId: this.sessionId,
              tokenLength: this.resumeToken?.length,
            });

            // info 通过事件分发器主动推送 resume-token 事件
            this.emitEvent({
              type: 'resume-token',
              data: {
                sessionId: this.sessionId,
                token: extractedToken,
              },
            } as RuntimeEventExt);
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
        // info 判断是否用户主动取消（abort 信号已触发）
        // info 用户取消属于预期行为，不应当作错误上报，状态回到 idle 允许后续会话
        const isUserAbort = !!this.options.abortSignal?.aborted;

        // info 清理会话级资源（approvalEmitter/审批注册表等），避免资源泄漏
        this.connection.teardownSession();
        // info 退还未注入的 steer 消息，避免 steer 卡死在 pending 队列
        this.handleUndeliveredSteer();

        if (isUserAbort) {
          // info 用户主动取消：回到 idle 状态，不上报错误，保留 eventQueue 供后续会话使用
          this.setState('idle');
          logger.info('[ClaudeCodeRuntimeDriver] 查询循环被用户取消', {
            sessionId: this.sessionId,
          });
        } else {
          // info 真实异常：上报错误并进入 error 终态
          this.setState('error');
          logger.error('[ClaudeCodeRuntimeDriver] 查询循环异常', {
            sessionId: this.sessionId,
            error,
          });

          // info error 为终态，关闭事件队列释放消费者，避免 runEventQueueLoop 卡死
          this.connection.closeEventQueue();

          if (this.options.onError) {
            this.options.onError(
              error instanceof Error ? error : new Error(String(error)),
            );
          }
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

  // info 运行事件队列消费循环
  // info 消费连接层 eventQueue 中的事件，将审批 chunk 转发到 onChunk 回调
  // info 其他类型事件转发到 onEvent 回调，确保连接层事件到达服务层消费者
  private async runEventQueueLoop(): Promise<void> {
    const events = this.connection.getEvents();
    try {
      for await (const event of events) {
        // info chunk 类型事件：提取 data 并转发到 onChunk 回调
        if (event.type === 'chunk' && event.data) {
          this.options.onChunk(event.data as UIMessageChunk);
        } else {
          // info 其他类型事件转发到 onEvent 回调
          this.emitEvent(event);
        }
      }
    } catch (error) {
      logger.error('[ClaudeCodeRuntimeDriver] 事件队列循环异常', {
        sessionId: this.sessionId,
        error,
      });
    }
  }

  // info 发射审批 chunk 到连接层事件队列
  // info 供 canUseTool 审批流程调用，将审批状态推送到渲染侧
  // info 委托给内部连接类的 emitApprovalChunk 方法
  emitApprovalChunk(chunk: UIMessageChunk): void {
    this.connection.emitApprovalChunk(chunk);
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
  // info connected 状态：推送到 sdkInputQueue 作为正常用户消息
  // info streaming 状态：通过 redirect 注入为 steer 消息（中途重定向）
  async send(input: AgentRuntimeUserInput): Promise<void> {
    logger.info('[ClaudeCodeRuntimeDriver] send 收到用户输入', {
      sessionId: this.sessionId,
      state: this.state,
      messageLength: input.message.length,
      isSystemReminder: input.systemReminder,
    });

    if (this.state === 'streaming') {
      // info streaming 状态：委托给 connection.redirect 处理（steer 语义）
      this.connection.redirect(input);
      return;
    }

    if (this.state === 'connected') {
      // info connected 状态：委托给 connection.send 推送到 sdkInputQueue
      await this.connection.send(input);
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

    // info 附件检测：steer hook 只能注入文本，附件会丢失，必须提前拒绝
    if (hasRedirectAttachments(input)) {
      logger.warn(
        '[ClaudeCodeRuntimeDriver] redirect 携带附件，拒绝 steer 注入（请在下一轮次发送）',
        {
          sessionId: this.sessionId,
          partsCount: input.parts?.length ?? 0,
        },
      );
      return false;
    }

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

  // info 检测模型是否支持视觉输入
  // info 通过模型能力解析模块判断，未知模型保守返回 false
  // info 调用方据此决定是否发送图片附件，避免不支持视觉的模型因图片报错
  resolveModelImageSupport(model: string, vendorId?: string): boolean {
    const caps = resolveModelCapabilities(model, vendorId ?? '');
    return caps.supportsVision;
  }

  // info 准备聊天消息：处理用户输入中的附件路由
  // info - 检测模型视觉能力，非视觉模型的图片附件降级为文本占位
  // info - 提取外部文件路径并附加到文本，供模型通过工具读取
  // info - 第一方文件条目（fileEntryId）保留标记，由上层解析为实际内容
  // info 返回处理后的内容和外部文件路径列表
  async prepareChatMessages(
    parts: UserInputPart[],
    options: { model: string; vendorId?: string },
  ): Promise<{
    content: string | Array<Record<string, unknown>>;
    attachmentPaths: string[];
  }> {
    // info 解析模型视觉能力
    const supportsImages = this.resolveModelImageSupport(
      options.model,
      options.vendorId,
    );

    // info 提取外部文件路径（file:// 协议和本地绝对路径）
    const attachmentPaths = extractAttachmentPaths(parts);

    // info 物化内容，根据视觉能力决定图片去留
    const content = materializeUserContent(parts, { supportsImages });

    // info 将外部文件路径附加到文本内容
    const finalContent = this.mergeAttachmentPaths(content, attachmentPaths);

    logger.info('[ClaudeCodeRuntimeDriver] prepareChatMessages 完成', {
      sessionId: this.sessionId,
      model: options.model,
      supportsImages,
      partsCount: parts.length,
      attachmentPathsCount: attachmentPaths.length,
    });

    return { content: finalContent, attachmentPaths };
  }

  // info 将外部文件路径合并到已物化的内容中
  // info 字符串内容直接追加；数组内容在末尾追加文本块
  private mergeAttachmentPaths(
    content: string | Array<Record<string, unknown>>,
    paths: string[],
  ): string | Array<Record<string, unknown>> {
    if (paths.length === 0) {
      return content;
    }
    // info 字符串形式：直接追加路径段落
    if (typeof content === 'string') {
      return appendAttachmentPaths(content, paths);
    }
    // info 数组形式：在末尾追加包含路径列表的文本块
    const pathsText = appendAttachmentPaths('', paths);
    return [...content, { type: 'text', text: pathsText }];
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

  // info 从 result 消息中提取 resume token
  // info 优先读取 session_id 字段，缺失时回退到 resume 字段
  // info 仅接受非空字符串，避免覆盖已有 token
  private extractResumeToken(
    record: Record<string, unknown>,
  ): string | undefined {
    if (!record || typeof record !== 'object') {
      return undefined;
    }

    // info 优先使用 session_id 字段
    const sessionId = record.session_id;
    if (typeof sessionId === 'string' && sessionId.length > 0) {
      return sessionId;
    }

    // info 回退到 resume 字段
    const resume = record.resume;
    if (typeof resume === 'string' && resume.length > 0) {
      return resume;
    }

    return undefined;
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
          const authToken = instance.getAuthToken();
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
            ...(authToken
              ? { OTEL_EXPORTER_OTLP_HEADERS: `authorization=Bearer ${authToken}` }
              : {}),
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

// info 用户输入部件类型从 ./types 共享引入
// info 此处重新导出以保持现有导入路径（../ClaudeCodeRuntimeDriver）的向后兼容
export type { UserInputPart } from './types';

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
// info 当模型不支持视觉时，图片部件降级为文本占位，避免请求被模型拒绝
export function materializeUserContent(
  parts: UserInputPart[],
  options?: { supportsImages?: boolean },
): string | Array<Record<string, unknown>> {
  // info 默认视为支持视觉，保持向后兼容
  const supportsImages = options?.supportsImages ?? true;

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

  // info 统计因模型不支持视觉而被过滤的图片附件数量
  let filteredImageCount = 0;

  for (const part of parts) {
    if (part.type === 'text' && part.text) {
      blocks.push({ type: 'text', text: part.text });
    } else if (canBeClaudeImage(part) && part.base64Data) {
      if (supportsImages) {
        // info 支持视觉：转换为 image content block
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
      } else {
        // info 不支持视觉：降级为文本占位，告知模型图片已省略
        filteredImageCount += 1;
        const fileName = deriveAttachmentDisplayName(part.filePath);
        blocks.push({
          type: 'text',
          text: `[图片附件 "${fileName}" 已省略：当前模型不支持视觉输入]`,
        });
      }
    }
  }

  // info 存在被过滤的图片时，追加汇总警告，便于模型整体感知附件缺失
  if (filteredImageCount > 0) {
    blocks.push({
      type: 'text',
      text: `[注意：${filteredImageCount} 个图片附件因当前模型不支持视觉能力已被过滤，请基于文本内容继续处理]`,
    });
  }

  return blocks;
}

// info 从文件路径派生显示名称（取最后一段路径作为文件名）
function deriveAttachmentDisplayName(filePath?: string): string {
  if (!filePath) {
    return '图片';
  }
  // info 兼容 Windows 和 Unix 路径分隔符
  const segments = filePath.split(/[/\\]/);
  return segments[segments.length - 1] || '图片';
}

// info 判断路径是否为本地文件路径（排除 data/http 协议）
function isLocalFilePath(path: string): boolean {
  if (!path) {
    return false;
  }
  // info 排除内联数据 URL 和远程网络地址
  return (
    !path.startsWith('data:') &&
    !path.startsWith('http://') &&
    !path.startsWith('https://')
  );
}

// info 从用户输入部件中提取外部文件绝对路径
// info 支持 file:// 协议和本地绝对路径，排除内联数据和远程地址
export function extractAttachmentPaths(parts: UserInputPart[]): string[] {
  const paths: string[] = [];
  for (const part of parts) {
    if (!part.filePath) {
      continue;
    }
    if (!isLocalFilePath(part.filePath)) {
      continue;
    }
    // info 处理 file:// 协议，转换为本地路径
    if (part.filePath.startsWith('file://')) {
      try {
        paths.push(fileURLToPath(part.filePath));
      } catch {
        // info file:// URL 解析失败时跳过该路径
      }
      continue;
    }
    // info 本地绝对路径直接收集
    paths.push(part.filePath);
  }
  return paths;
}

// info 检测用户输入是否携带附件（用于 redirect steer 注入前的拒绝判断）
// info 判定规则：存在非 text 部件、或 text 部件携带外部文件路径/文件条目 ID
// info 这些场景下 steer hook 无法完整携带内容，必须在下一轮次发送
export function hasRedirectAttachments(input: AgentRuntimeUserInput): boolean {
  // info 无 parts 字段时视为纯文本消息，允许 redirect
  if (!input.parts || input.parts.length === 0) {
    return false;
  }

  for (const part of input.parts) {
    // info 非文本部件（图片等）一律视为附件
    if (part.type !== 'text') {
      return true;
    }
    // info 文本部件携带外部文件路径，需通过工具读取，steer 无法携带
    if (part.filePath) {
      return true;
    }
    // info 文本部件携带第一方文件条目 ID，需上层解析为实际内容
    if (part.fileEntryId) {
      return true;
    }
  }
  return false;
}

// info 将外部文件路径附加到文本末尾，供模型通过工具读取
// info 路径列表以可读的列表形式追加到原文本之后
export function appendAttachmentPaths(text: string, paths: string[]): string {
  if (paths.length === 0) {
    return text;
  }
  // info 构建路径列表文本
  const list = paths.map((p) => `- ${p}`).join('\n');
  const section = `已附加文件（可通过工具按以下绝对路径读取）：\n${list}`;
  return text.trim() ? `${text}\n\n${section}` : section;
}
