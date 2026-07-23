// info StreamManager — 流生命周期管理 + Listener 扇出广播
// info 管理所有活跃流，支持：创建流 / 注册监听器 / 广播 chunk / late-attach 重放 / 死链清理 / 优雅停机

import { StreamBuffer } from './StreamBuffer';
import { KeyedMutex } from './KeyedMutex';
import { buildCompactReplay } from './compactReplay';
import { AiRuntimeError } from '../types';
import { aiLogger } from '../../../logger';
import type { PersistenceBackend } from '../session/PersistenceBackend';
import type { ModelMessage } from 'ai';

import type {
  StreamStatus,
  StreamListener,
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
  ActiveStream,
  StreamExecution,
  TopicSnapshot,
  ExecutionSnapshot,
  AttachResult,
} from './types';

// info 默认缓冲上限
const DEFAULT_MAX_BUFFER_CHUNKS = 10000;
// info M3: 流优雅退出宽限期（30s），abort 后保留流供重连
const GRACE_PERIOD_MS = 30_000;

// info M1: 后台模式策略
export type BackgroundMode = 'keep' | 'abort';

// info StreamManager 配置
export interface StreamManagerConfig {
  // info 缓冲上限
  maxBufferChunks?: number;
  // info M1: 后台模式 — 'abort' 时 0 订阅者自动中止流，'keep' 时保留
  backgroundMode?: BackgroundMode;
  // info M3: 宽限期（ms），abort 后延迟清除流
  gracePeriodMs?: number;
}

// info StreamManager 类
export class StreamManager {
  // info 活跃流映射（topicId → ActiveStream）
  private activeStreams: Map<string, ActiveStream> = new Map();
  // info 调度锁（按 conversationId 键控）
  private dispatchLock: KeyedMutex = new KeyedMutex();
  // info 缓冲上限（传递给每个 StreamBuffer）
  private readonly maxBufferChunks: number;
  // info M1: 后台模式策略
  private readonly backgroundMode: BackgroundMode;
  // info M3: 宽限期
  private readonly gracePeriodMs: number;

  constructor(config: StreamManagerConfig | number = DEFAULT_MAX_BUFFER_CHUNKS) {
    // info 向后兼容：传入数字时作为 maxBufferChunks
    if (typeof config === 'number') {
      this.maxBufferChunks = config;
      this.backgroundMode = 'keep';
      this.gracePeriodMs = GRACE_PERIOD_MS;
    } else {
      this.maxBufferChunks = config.maxBufferChunks ?? DEFAULT_MAX_BUFFER_CHUNKS;
      this.backgroundMode = config.backgroundMode ?? 'keep';
      this.gracePeriodMs = config.gracePeriodMs ?? GRACE_PERIOD_MS;
    }
  }

  // info 创建新流 — 返回 ActiveStream 对象
  createStream(topicId: string): ActiveStream {
    // info 已存在则直接返回（幂等）
    const existing = this.activeStreams.get(topicId);
    if (existing) return existing;

    const stream: ActiveStream = {
      topicId,
      status: 'pending',
      executions: new Map(),
      listeners: new Map(),
    };
    this.activeStreams.set(topicId, stream);
    return stream;
  }

  // info 创建执行单元 — 绑定到指定 Topic
  createExecution(topicId: string, executionId: string): StreamExecution {
    const stream = this.createStream(topicId);
    // info 已存在则返回
    const existing = stream.executions.get(executionId);
    if (existing) return existing;

    const execution: StreamExecution = {
      executionId,
      status: 'streaming',
      buffer: new StreamBuffer(this.maxBufferChunks),
      loopPromise: Promise.resolve(),
      abortController: new AbortController(),
    };
    stream.executions.set(executionId, execution);
    return execution;
  }

  // info 注册监听器 — 含 late-attach 重放（M2: 使用 compact replay 合并连续 chunk）
  addListener(topicId: string, listener: StreamListener): void {
    const stream = this.createStream(topicId);

    // info 去重：已存在同 ID 的 Listener 则覆盖
    stream.listeners.set(listener.id, listener);

    // info late-attach 重放：新注册的 Listener 收到所有执行单元的缓冲区快照
    for (const [, execution] of stream.executions) {
      const snapshot = execution.buffer.getSnapshot();
      if (snapshot.droppedChunks > 0) {
        // info 日志：提示有 chunk 被丢弃
        aiLogger.warn(
          `[StreamManager] late-attach for topic=${topicId} execution=${execution.executionId}: ` +
          `${snapshot.droppedChunks} chunks dropped, ${snapshot.chunks.length} chunks replayed`,
        );
      }
      // info M2: 使用 buildCompactReplay 合并连续同类型 chunk 后重放，减少 IPC 消息量
      const compactChunks = buildCompactReplay(snapshot.chunks);
      for (const chunk of compactChunks) {
        this.safeDispatch(listener, 'onChunk', chunk);
      }
    }
  }

  // info 注销监听器
  removeListener(topicId: string, listenerId: string): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;
    stream.listeners.delete(listenerId);

    // info 无监听器时清理空流
    if (stream.listeners.size === 0 && stream.executions.size === 0) {
      this.activeStreams.delete(topicId);
    }
  }

  // info 设置执行单元的 loopPromise — 调用方在获知实际流循环 Promise 后赋值
  // info 使得 onStop() 能等待所有活跃流完成而非立即返回
  setLoopPromise(topicId: string, executionId: string, promise: Promise<void>): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;
    const execution = stream.executions.get(executionId);
    if (execution) {
      execution.loopPromise = promise;
    }
  }

  // info 获取活跃流
  getStream(topicId: string): ActiveStream | undefined {
    return this.activeStreams.get(topicId);
  }

  // info F1: 设置流创建者 webContents.id — 用于 attach 端点归属校验
  // info 由 streamOpen/handleEdgeStreamChat 在创建流后显式调用
  // info 幂等：重复调用覆盖（首次设置后不应再变，但流可能被复用）
  setStreamCreator(topicId: string, webContentsId: number): void {
    const stream = this.activeStreams.get(topicId);
    if (stream) {
      stream.creatorWebContentsId = webContentsId;
    }
  }

  // info F1: 获取流创建者 webContents.id — 用于 attach 端点归属校验
  // info 返回 undefined 表示流不存在或未设置创建者（向后兼容，不校验）
  getStreamCreator(topicId: string): number | undefined {
    const stream = this.activeStreams.get(topicId);
    return stream?.creatorWebContentsId;
  }

  // info 更新流状态
  updateStatus(topicId: string, status: StreamStatus): void {
    const stream = this.activeStreams.get(topicId);
    if (stream) {
      stream.status = status;
    }
  }

  // info 推送 chunk 到指定 Topic 的所有监听器 + 写入缓冲区
  // info fire-and-forget 派发（热路径不 await，错误由 safeDispatch 内部捕获）
  broadcastChunk(topicId: string, executionId: string, payload: StreamChunkPayload): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 写入执行单元缓冲区
    const execution = stream.executions.get(executionId);
    if (execution) {
      execution.buffer.push(payload);
    }

    // info 扇出到所有 Listener（并发 fire-and-forget，错误由 safeDispatch 捕获）
    for (const [, listener] of stream.listeners) {
      this.safeDispatch(listener, 'onChunk', payload);
    }

    // info 清理死链
    this.cleanupDeadListeners(topicId);
  }

  // info 推送完成事件到所有监听器
  async broadcastDone(topicId: string, payload: StreamDonePayload): Promise<void> {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 更新执行单元状态
    const execution = stream.executions.get(payload.executionId);
    if (execution) {
      execution.status = 'done';
      execution.finalMessage = payload.finalMessage;
    }

    // info P0-E: 多 execution 聚合判定 — 单 exec 完成不终结 topic
    // info 仅当所有 execution 都到达终态（done/aborted/error）才把 topic 设为 done
    stream.status = this.computeTopicStatus(stream);

    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onDone', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);
    this.cleanupDeadListeners(topicId);
  }

  // info 推送错误事件到所有监听器
  async broadcastError(topicId: string, payload: StreamErrorPayload): Promise<void> {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 更新执行单元状态
    const execution = stream.executions.get(payload.executionId);
    if (execution) {
      execution.status = 'error';
      // info A12: 存储错误对象，供 attach 跨窗口重连时返回
      execution.error = payload.error;
    }
    // info P0-E: 错误优先级高于 done/aborted，但仍走聚合（其他 exec 可能仍在 streaming）
    stream.status = this.computeTopicStatus(stream, 'error');

    // info 从 AiRuntimeError 提取结构化字段填充到 payload
    if (payload.error instanceof AiRuntimeError) {
      payload.errorCode = payload.error.code;
      payload.retryable = payload.error.retryable;
      payload.statusCode = payload.error.statusCode;
      payload.retryAfterMs = payload.error.retryAfterMs;
    }

    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onError', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);
    this.cleanupDeadListeners(topicId);
  }

  // info 推送暂停事件到所有监听器
  async broadcastPaused(topicId: string, payload: StreamDonePayload): Promise<void> {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 更新执行单元状态
    const execution = stream.executions.get(payload.executionId);
    if (execution) {
      execution.status = 'aborted';
    }
    // info P0-E: 多 execution 聚合判定
    stream.status = this.computeTopicStatus(stream, 'aborted');

    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onPaused', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);
    this.cleanupDeadListeners(topicId);
  }

  // info 中止流（带原因字符串，用于区分用户取消/超时/关机等场景）
  abort(topicId: string, reason: string = 'user-requested'): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    for (const [, execution] of stream.executions) {
      if (!execution.abortController.signal.aborted) {
        execution.abortController.abort(reason);
      }
    }
    stream.status = 'aborted';
  }

  // info 优雅停机 — 等待所有活跃流完成后退出
  async onStop(): Promise<void> {
    // info 中止所有活跃流（app-shutdown 原因）
    for (const [topicId] of this.activeStreams) {
      this.abort(topicId, 'app-shutdown');
    }

    // info 等待所有执行单元的 loopPromise 完成
    const allPromises: Promise<void>[] = [];
    for (const [, stream] of this.activeStreams) {
      for (const [, execution] of stream.executions) {
        allPromises.push(execution.loopPromise);
      }
    }

    if (allPromises.length > 0) {
      await Promise.allSettled(allPromises);
    }

    // info 清空所有流
    this.activeStreams.clear();
  }

  // info 带 dispatch lock 执行（防止同一 conversationId 并发调度）
  async withDispatchLock<T>(topicId: string, fn: () => Promise<T>): Promise<T> {
    return this.dispatchLock.runExclusive(topicId, fn);
  }

  // info 广播审批请求 — 工具 needsApproval 返回 true 时调用
  // info 将 topic 状态设为 awaiting-approval，推送给所有监听器
  async broadcastApprovalRequest(
    topicId: string,
    executionId: string,
    approvalId: string,
    toolCallId: string,
    toolName: string,
    providerMetadata?: Record<string, unknown>,
  ): Promise<void> {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 更新流和执行为 awaiting-approval 状态
    stream.status = 'awaiting-approval';
    const execution = stream.executions.get(executionId);
    if (execution) {
      execution.status = 'awaiting-approval';
      execution.awaitingApproval = true;
    }

    // info 构造审批请求 chunk
    const payload: StreamChunkPayload = {
      topicId,
      executionId,
      chunk: {
        type: 'tool-approval-request',
        approvalId,
        toolCallId,
        toolName,
        providerMetadata,
      },
    };

    // info 写入缓冲区
    if (execution) {
      execution.buffer.push(payload);
    }

    // info 扇出到所有 Listener
    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onChunk', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);

    this.cleanupDeadListeners(topicId);
  }

  // info 广播 compact 事件 — 上下文摘要压缩开始/完成/失败时通知监听器
  async broadcastCompactEvent(
    topicId: string,
    executionId: string,
    status: 'start' | 'complete' | 'error',
    details?: { summarizedMessageCount?: number; summaryPreview?: string; error?: string },
  ): Promise<void> {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 构造 compact chunk
    const payload: StreamChunkPayload = {
      topicId,
      executionId,
      chunk: {
        type: 'compact',
        status,
        ...details,
      },
    };

    // info 写入缓冲区
    const execution = stream.executions.get(executionId);
    if (execution) {
      execution.buffer.push(payload);
    }

    // info 扇出到所有 Listener
    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onChunk', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);

    this.cleanupDeadListeners(topicId);
  }

  // info 恢复流 — 审批通过后将 awaiting-approval 状态切换回 streaming
  // info 缓冲策略：不清空缓冲区，保留已有 chunks 供 late-attach 重放
  // info 后续 broadcastChunk 继续追加到同一执行单元的缓冲区
  resumeStream(topicId: string, executionId: string): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    stream.status = 'streaming';
    const execution = stream.executions.get(executionId);
    if (execution) {
      execution.status = 'streaming';
      execution.awaitingApproval = false;
    }
  }

  // info A9: 广播 topic 级错误到非持久化 Listener（持久化失败兜底）
  // info 场景：PersistenceListener 持久化失败后，renderer 已被告知 turn 成功
  // info 此方法修正 live renderer 状态：通知非 persistence listener 错误发生
  // info 跳过 persistence listener（它们刚失败，再调用会循环）
  // info 不更新 execution/stream 状态（流已完成，仅修正 listener 视图）
  // info 无活跃流时 no-op（流已清除，无需修正）
  // info TD2: 跳过逻辑改用 listener.kind 显式契约，替代 ID 前缀匹配（脆弱、易误判）
  broadcastTopicError(topicId: string, error: Error, executionId: string = 'default'): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    const payload: StreamErrorPayload = {
      topicId,
      executionId,
      error,
    };

    for (const [, listener] of stream.listeners) {
      // info TD2: 跳过 persistence listener（显式 kind 契约，替代 ID 前缀匹配）
      // info 旧实现 listener.id.startsWith('persistence') 脆弱：用户传入 id 不以 'persistence' 开头则失效
      if (listener.kind === 'persistence') continue;
      try {
        const result = listener.onError(payload);
        // info 异步 listener 的 Promise rejection 静默处理（不阻塞其他 listener）
        if (result instanceof Promise) {
          result.catch((err) => {
            aiLogger.warn(
              `[StreamManager] broadcastTopicError listener "${listener.id}" threw: ` +
                `${err instanceof Error ? err.message : String(err)}`,
            );
          });
        }
      } catch (err) {
        aiLogger.warn(
          `[StreamManager] broadcastTopicError listener "${listener.id}" threw: ` +
            `${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  // info A10: 启动时清理崩溃残留的 pending 消息
  // info 场景：主进程崩溃重开后，DB 中残留的 pending assistant 行永远显示"思考中"
  // info 调用时机：app.whenReady 后、任何流创建前调用一次（main.ts boot 序列）
  // info 幂等：多次调用安全（findPendingMessages 只返回 still-pending 行）
  // info 注意：此方法不阻塞流创建（boot 早于窗口创建，竞态理论存在但实际不会发生）
  async reconcileStalePendingMessages(backend: PersistenceBackend): Promise<void> {
    try {
      const staleIds = await backend.findPendingMessages();
      if (staleIds.length === 0) return;
      aiLogger.info(
        `[StreamManager] 清理崩溃残留 pending 消息: ${staleIds.length} 条`,
      );
      await backend.markMessagesError(staleIds);
    } catch (err) {
      aiLogger.error(
        `[StreamManager] reconcileStalePendingMessages 失败: ` +
          `${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // info A11: inspect 诊断快照 — 零侵入只读视图
  // info 用于诊断/调试/测试，不暴露可变内部状态
  // info 返回 TopicSnapshot 或 undefined（topic 不存在时）
  inspect(topicId: string): TopicSnapshot | undefined {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return undefined;

    const executions: ExecutionSnapshot[] = [];
    for (const [, exec] of stream.executions) {
      executions.push({
        executionId: exec.executionId,
        status: exec.status,
        abortSignal: exec.abortController.signal,
        bufferedChunkCount: exec.buffer.length,
        droppedChunks: exec.buffer.droppedCount,
        finalMessage: exec.finalMessage,
        awaitingApproval: exec.awaitingApproval,
      });
    }

    return {
      topicId: stream.topicId,
      status: stream.status,
      isMultiModel: stream.executions.size > 1,
      listenerIds: [...stream.listeners.keys()],
      executions,
    };
  }

  // info A12: attach 跨窗口重连 — 返回结构化结果
  // info 场景：多窗口/窗口崩溃重开时，新窗口需获取流的当前状态（finalMessage/error/缓冲区快照）
  // info 与 addListener 区别：返回 AttachResult，调用方负责重放 bufferedChunks
  // info 终态流（done/aborted/error）不附加 listener（流已结束，无需订阅未来 chunk）
  // info 活跃流附加 listener 并返回缓冲区快照（已 compact 合并）
  attach(topicId: string, listener: StreamListener): AttachResult {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return { status: 'not-found' };

    // info 终态流：返回 finalMessages，不附加 listener
    if (stream.status === 'done' || stream.status === 'aborted') {
      const finalMessages = this.collectFinalMessages(stream);
      return {
        status: stream.status === 'aborted' ? 'paused' : 'done',
        finalMessages,
      };
    }

    // info 错误态：返回首个 execution 的 error
    if (stream.status === 'error') {
      return { status: 'error', error: this.collectFirstError(stream) };
    }

    // info 活跃流：附加 listener 并返回缓冲区快照（调用方负责重放）
    stream.listeners.set(listener.id, listener);

    let totalDropped = 0;
    const bufferedChunks: StreamChunkPayload[] = [];
    for (const [, exec] of stream.executions) {
      const snapshot = exec.buffer.getSnapshot();
      totalDropped += snapshot.droppedChunks;
      // info M2: 每个执行单元独立 compact 合并，保持 text-delta/think 合并的执行单元边界
      bufferedChunks.push(...buildCompactReplay(snapshot.chunks));
    }

    if (totalDropped > 0) {
      aiLogger.warn(
        `[StreamManager] attach: 缓冲区溢出丢失 ${totalDropped} chunks, topic=${topicId}`,
      );
    }

    return { status: 'attached', bufferedChunks, droppedChunks: totalDropped };
  }

  // info 获取活跃流数量
  get activeCount(): number {
    return this.activeStreams.size;
  }

  // ──────────────── private ────────────────

  // info A12: 收集所有 execution 的 finalMessage（跳过 undefined）
  // info 用于 attach 返回终态流的最终消息列表
  private collectFinalMessages(stream: ActiveStream): ModelMessage[] {
    const finalMessages: ModelMessage[] = [];
    for (const [, exec] of stream.executions) {
      if (exec.finalMessage) {
        finalMessages.push(exec.finalMessage);
      }
    }
    return finalMessages;
  }

  // info A12: 提取首个含 error 的 execution 的错误对象
  // info 用于 attach 返回错误态流的首个错误
  private collectFirstError(stream: ActiveStream): Error | undefined {
    for (const [, exec] of stream.executions) {
      if (exec.error) {
        return exec.error;
      }
    }
    return undefined;
  }

  // info 安全派发 — 捕获 Listener 异常，await 异步监听器防止 Promise rejection 丢失
  // info 单个 Listener 异常不影响其他 Listener
  private async safeDispatch(
    listener: StreamListener,
    method: 'onChunk' | 'onDone' | 'onPaused' | 'onError',
    payload: StreamChunkPayload | StreamDonePayload | StreamErrorPayload,
  ): Promise<void> {
    try {
      const result = (listener[method] as (p: typeof payload) => void | Promise<void>)(payload);
      if (result instanceof Promise) {
        await result;
      }
    } catch (err) {
      aiLogger.warn(
        `[StreamManager] Listener "${listener.id}" threw on ${method}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  // info P0-E: 计算多 execution 聚合状态 — 综合所有 exec 状态判定 topic 状态
  // info 优先级：error > aborted > awaiting-approval > streaming > done
  // info 仅当所有 exec 都到达终态时才把 topic 设为对应终态（done/aborted/error）
  // info 否则保持 streaming（至少一个 exec 还在跑）
  private computeTopicStatus(
    stream: ActiveStream,
    forcedOverride?: StreamStatus,
  ): StreamStatus {
    // info 强制覆盖（如 broadcastError 强制升优先级）
    if (forcedOverride === 'error') return 'error';

    const executions = Array.from(stream.executions.values());
    if (executions.length === 0) return stream.status;

    // info 任一 exec 在 awaiting-approval → topic 进入 awaiting-approval
    if (executions.some((e) => e.status === 'awaiting-approval')) {
      return 'awaiting-approval';
    }
    // info 任一 exec 还在 streaming/pending → topic 保持 streaming
    if (executions.some((e) => e.status === 'streaming' || e.status === 'pending')) {
      return 'streaming';
    }
    // info 所有 exec 进入终态：error 优先于 aborted 优先于 done
    if (executions.some((e) => e.status === 'error')) return 'error';
    if (executions.some((e) => e.status === 'aborted')) return 'aborted';
    return 'done';
  }

  // info 清理死链 — 移除 isAlive() 返回 false 的 Listener
  // info M1: backgroundMode='abort' 时，0 订阅者自动中止流
  private cleanupDeadListeners(topicId: string): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    for (const [id, listener] of stream.listeners) {
      try {
        if (!listener.isAlive()) {
          stream.listeners.delete(id);
        }
      } catch {
        stream.listeners.delete(id);
      }
    }

    // info M1: 后台模式 abort — 0 订阅者且流仍在 streaming 时自动中止
    if (
      this.backgroundMode === 'abort' &&
      stream.listeners.size === 0 &&
      (stream.status === 'streaming' || stream.status === 'pending')
    ) {
      aiLogger.info(
        `[StreamManager] backgroundMode=abort: 0 订阅者，自动中止 topic=${topicId}`,
      );
      this.abort(topicId, 'background-no-subscribers');
      // info M3: 延迟清除流（宽限期），给重连留时间
      this.scheduleGracefulCleanup(topicId);
    }
  }

  // info M3: 延迟清除流 — 宽限期后从 activeStreams 移除
  private scheduleGracefulCleanup(topicId: string): void {
    const timer = setTimeout(() => {
      const stream = this.activeStreams.get(topicId);
      // info 宽限期结束后，如果流已完成/中止/出错且仍无监听器，则清除
      if (
        stream &&
        stream.listeners.size === 0 &&
        (stream.status === 'done' ||
          stream.status === 'aborted' ||
          stream.status === 'error')
      ) {
        this.activeStreams.delete(topicId);
        aiLogger.info(
          `[StreamManager] 宽限期清除流: topic=${topicId}`,
        );
      }
    }, this.gracePeriodMs);
    // info N10: unref 防止定时器阻止进程退出
    timer.unref?.();
  }
}

// info TD4: buildCompactReplay 已迁移至 ./compactReplay.ts（独立工具模块）
// info StreamManager.ts 通过 import { buildCompactReplay } from './compactReplay' 引用
