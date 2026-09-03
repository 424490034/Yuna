// info StreamManager — 流生命周期管理 + Listener 扇出广播
// info 管理所有活跃流，支持：创建流 / 注册监听器 / 广播 chunk / late-attach 重放 / 死链清理 / 优雅停机

import { StreamBuffer } from './StreamBuffer';
import { KeyedMutex } from './KeyedMutex';
import { buildCompactReplay } from './compactReplay';
import { AiRuntimeError } from '../types';
import { aiLogger } from '../../../logger';
import type { PersistenceBackend } from '../session/PersistenceBackend';
import type { ModelMessage } from 'ai';
import { TraceFlushListener } from './listeners/TraceFlushListener';
import type { TraceStorageService } from '../../observability/storage/TraceStorageService';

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
import type {
  SendInput,
  SendResult,
  DispatchStreamResult,
  UnifiedStreamRequest,
} from './context/dispatch';
import type { PreparedModel } from './context/ChatContextProvider';
import {
  chatStreamLifecycle,
  promptStreamLifecycle,
  type StreamLifecycle,
} from './lifecycle/StreamLifecycle';
import { isAgentSessionTopic, extractAgentSessionId } from '../../agentSession/topic';

// info 默认缓冲上限
const DEFAULT_MAX_BUFFER_CHUNKS = 10000;
// info M3: 流优雅退出宽限期（30s），abort 后保留流供重连
const GRACE_PERIOD_MS = 30_000;
// info P1-F: 审批空闲超时（2 小时）
// info 流进入 awaiting-approval 后启动定时器，期间无任何审批相关事件则自动 abort
// info 防止用户忘记审批导致流永久占用资源
export const APPROVAL_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;

// info 判定流是否处于活跃状态（pending / streaming）
// info awaiting-approval 不视为活跃，steer 入队时会立即调度延续
function isLiveStatus(status: StreamStatus): boolean {
  return status === 'pending' || status === 'streaming';
}

// info P2-A: 流追踪 span 接口 - 轻量级抽象，未来可接入真正的 OTel
// info 提供 setAttribute / setStatus / recordException / end 四个核心方法
interface StreamSpan {
  setAttribute(key: string, value: string | number | boolean): void;
  setStatus(status: 'ok' | 'error', message?: string): void;
  recordException(error: Error): void;
  end(): void;
}

// info P2-A: no-op span 实现 - 当无 OTel SDK 时使用，所有方法空实现
// info 未来接入 OTel 时替换为真正的 span 包装器
class NoopStreamSpan implements StreamSpan {
  setAttribute(_key: string, _value: string | number | boolean): void {
    // no-op
  }
  setStatus(_status: 'ok' | 'error', _message?: string): void {
    // no-op
  }
  recordException(_error: Error): void {
    // no-op
  }
  end(): void {
    // no-op
  }
}

// info GenAI 标准属性 - OTel GenAI 语义约定
// info 参考 turnSpanAttributes 实现，对齐 chat 操作的标准属性集
// info 捕获的 prompt/answer 文本上限 - 调试内容，仅在 trace store 激活时可见
const MAX_CONTENT_CHARS = 8 * 1024;

// info 截断超长字符串 - 超过上限时尾部追加截断标记
function truncateContent(str: string, max: number): string {
  return str.length > max
    ? `${str.slice(0, max)}…[truncated ${str.length - max} chars]`
    : str;
}

// info 从 ModelMessage 提取纯文本内容 - 拼接所有 text part
// info 兼容 string content 和数组 content（TextPart 数组）
function extractMessageText(message: unknown): string {
  if (!message || typeof message !== 'object') return '';
  const msg = message as { content?: unknown };
  const content = msg.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (
          part &&
          typeof part === 'object' &&
          'type' in part &&
          (part as { type: string }).type === 'text' &&
          'text' in part &&
          typeof (part as { text?: string }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

// info 从 ModelMessage 计数工具调用 - 统计 ToolCallPart 数量
// info 兼容 string content（无工具调用）和数组 content
function countToolCalls(message: unknown): number {
  if (!message || typeof message !== 'object') return 0;
  const msg = message as { content?: unknown };
  const content = msg.content;
  if (!Array.isArray(content)) return 0;
  return content.filter((part) => {
    if (
      part &&
      typeof part === 'object' &&
      'type' in part &&
      typeof (part as { type: string }).type === 'string'
    ) {
      const type = (part as { type: string }).type;
      // info 工具调用 part 类型：tool-call（AI SDK v5）
      return type === 'tool-call';
    }
    return false;
  }).length;
}

// info P2-A: 创建流的根 span
// info span 名称：chat.stream.{topicId}，携带 GenAI 标准属性 + 内部追踪属性
// info GenAI 标准属性：gen_ai.operation.name / gen_ai.conversation.id / gen_ai.request.model
// info 当前返回 no-op span，未来接入 OTel 时返回真正的 span
function createRootSpan(
  topicId: string,
  attributes: {
    modelId?: string;
    trigger?: string;
  },
): StreamSpan {
  const span = new NoopStreamSpan();
  // info 内部追踪属性（向后兼容）
  span.setAttribute('topic.id', topicId);
  // info GenAI 标准属性 - OTel GenAI 语义约定
  span.setAttribute('gen_ai.operation.name', 'chat');
  span.setAttribute('gen_ai.conversation.id', topicId);
  if (attributes.modelId) {
    span.setAttribute('model.id', attributes.modelId);
    // info GenAI 请求模型属性 - 记录请求时指定的模型
    span.setAttribute('gen_ai.request.model', attributes.modelId);
  }
  if (attributes.trigger) {
    span.setAttribute('stream.trigger', attributes.trigger);
  }
  return span;
}

// info Turn 输入属性参数 - 应用 GenAI 输入属性到 span
// info 由调用方在请求构建完成后调用（dispatch/prepareDispatch 阶段）
export interface TurnInputInfo {
  // info 会话主题标识
  topicId: string;
  // info 模型标识（provider/model 格式或纯 modelId）
  modelId?: string;
  // info 操作类型 - 'chat' 为普通对话，'invoke_agent' 为 agent 会话
  operation?: 'chat' | 'invoke_agent';
  // info 消息列表 - 提取最后一条用户消息文本作为 inputs 属性
  messages?: unknown[];
}

// info 应用 turn 输入属性到 span - 在流启动后、chunk 流转前调用
// info 设置 GenAI 输入属性：inputs（最后一条用户消息文本，8KB 截断）
// info best-effort：异常不阻断流，仅记录警告
export function applyTurnInputAttributes(
  span: StreamSpan,
  info: TurnInputInfo,
): void {
  try {
    // info 操作类型 - 默认 chat
    span.setAttribute('gen_ai.operation.name', info.operation ?? 'chat');
    // info 会话标识
    span.setAttribute('gen_ai.conversation.id', info.topicId);
    // info 请求模型 - 解析 unique model id 后设置
    if (info.modelId) {
      span.setAttribute('gen_ai.request.model', info.modelId);
    }
    // info 输入文本 - 最后一条用户消息的文本内容（8KB 截断）
    const prompt = lastUserMessageText(info.messages);
    if (prompt) {
      span.setAttribute('inputs', truncateContent(prompt, MAX_CONTENT_CHARS));
    }
  } catch (err) {
    aiLogger.warn(
      `[StreamManager] applyTurnInputAttributes 失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// info 提取最后一条含文本内容的用户消息 - 触发本轮 turn 的 prompt
// info 跳过无文本 part 的尾部 user 消息（如 tool-result-only）
function lastUserMessageText(messages: unknown[] | undefined): string | undefined {
  if (!messages?.length) return undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object') continue;
    const role = (msg as { role?: string }).role;
    if (role !== 'user') continue;
    const text = extractMessageText(msg);
    if (text) return text;
  }
  return undefined;
}

// info P2-A: 应用 turn 输出属性到 span
// info 在 done 时记录最终消息的角色、GenAI 输出属性、工具调用计数
// info best-effort：异常不阻断流
function applyTurnOutputAttributes(
  span: StreamSpan,
  finalMessage: unknown,
  modelId?: string,
): void {
  try {
    // info 内部属性（向后兼容）
    if (finalMessage && typeof finalMessage === 'object' && 'role' in finalMessage) {
      const role = (finalMessage as { role: string }).role;
      span.setAttribute('output.role', role);
    }
    // info GenAI 响应模型属性 - 记录实际生成响应的模型
    if (modelId) {
      span.setAttribute('gen_ai.response.model', modelId);
    }
    // info 工具调用计数 - 统计本轮 turn 中模型发起的工具调用数量
    const toolCalls = countToolCalls(finalMessage);
    if (toolCalls > 0) {
      span.setAttribute('cs.tool_calls', toolCalls);
    }
    // info 输出文本 - 拼接最终消息的文本内容（8KB 截断）
    const outputText = extractMessageText(finalMessage);
    if (outputText) {
      span.setAttribute('outputs', truncateContent(outputText, MAX_CONTENT_CHARS));
    }
  } catch (err) {
    aiLogger.warn(
      `[StreamManager] applyTurnOutputAttributes 失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// info P2-A: 结束根 span - 幂等，重复调用 no-op
// info 在 broadcastDone/broadcastError/broadcastPaused 时调用
// info 记录最终状态（success/error/aborted）并结束 span
function endRootSpan(
  exec: StreamExecution,
  outcome: 'ok' | 'aborted' | 'error',
  error?: Error,
): void {
  const span = exec.rootSpan as StreamSpan | undefined;
  if (!span) return;
  exec.rootSpan = undefined;
  try {
    if (exec.finalMessage) {
      // info 传入 executionId 作为 modelId - 记录 GenAI 响应模型属性
      applyTurnOutputAttributes(span, exec.finalMessage, exec.executionId);
    }
    if (outcome === 'ok') {
      span.setStatus('ok');
    } else if (outcome === 'aborted') {
      span.setStatus('error', 'aborted');
    } else {
      const message = error?.message ?? 'stream execution errored';
      span.setStatus('error', message);
      if (error) span.recordException(error);
    }
    span.end();
  } catch (err) {
    aiLogger.warn(
      `[StreamManager] 结束根 span 失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// info M1: 后台模式策略
export type BackgroundMode = 'keep' | 'abort';

// info P0-B: steer 继续队列项 - 用户在流运行中发送的后续消息
export interface PendingSteerItem {
  // info 用户消息标识（已由调用方持久化或携带上下文）
  userMessageId: string;
  // info 推理力度（可选，仅 reasoning 模型有效）
  reasoningEffort?: string;
}

// info P0-B: steer 延续处理器 - 由上层注册，决定如何启动下一轮 steer
// info StreamManager 只负责队列与调度时机，具体启动逻辑由 handler 实现
// info 对 Agent Session：handler 委托给 AgentSessionRuntimeService
// info 对 Edge AI：handler 从 userMessageId 取回消息内容并重新调度
// info carriedListeners：旧流中的渲染端 listener（D10，对齐 cherry carried listeners），
// info   续跑轮启动时应将其重新挂载，保证渲染端窗口继续接收流式事件
export type SteerContinuationHandler = (
  topicId: string,
  userMessageId: string,
  reasoningEffort?: string,
  carriedListeners?: StreamListener[],
) => Promise<void>;

// info P2-B: Agent 运行时 turn 输入参数
export interface StartRuntimeTurnInput {
  // info 会话主题标识
  topicId: string;
  // info 执行单元标识
  executionId: string;
  // info 启动函数 - 由 StreamManager.send 调用以启动流循环
  start: () => Promise<void>;
  // info 额外监听器（runtime turn 的订阅者，可选）
  listeners?: StreamListener[];
  // info 中止控制器（可选，关联到 execution 的 abortController）
  abortController?: AbortController;
  // info 根追踪 span（可选，覆盖默认创建的 span）
  rootSpan?: unknown;
}

// info StreamManager 配置
export interface StreamManagerConfig {
  // info 缓冲上限
  maxBufferChunks?: number;
  // info M1: 后台模式 — 'abort' 时 0 订阅者自动中止流，'keep' 时保留
  backgroundMode?: BackgroundMode;
  // info M3: 宽限期（ms），abort 后延迟清除流
  gracePeriodMs?: number;
  // info P1-F: 审批空闲超时（ms），awaiting-approval 期间无活动则自动 abort
  // info 默认 2 小时，测试场景可注入更短值
  approvalIdleTimeoutMs?: number;
  // info TraceStorageService 实例 - 提供时自动为每个流注册 TraceFlushListener
  // info 流终态时自动 flush trace span 到磁盘，避免 trace 数据滞留内存
  // info 未提供或未激活时为 no-op
  traceStorageService?: TraceStorageService;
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
  // info P1-F: 审批空闲超时（ms）
  // info 流进入 awaiting-approval 后，期间无活动则自动 abort
  private readonly approvalIdleTimeoutMs: number;

  // info TraceStorageService 实例 - 提供时为每个流自动注册 TraceFlushListener
  // info undefined 时 trace flush 功能禁用（trace 未启用场景）
  private readonly traceStorageService?: TraceStorageService;

  // info P0-B: steer 继续队列（topicId -> 待处理 steer 列表）
  // info 当前流完成后自动调度下一个，实现链式 steer
  private readonly pendingSteers: Map<string, PendingSteerItem[]> = new Map();
  // info P0-B: 正在启动 steer 延续的 topicId 集合 - 去重防止重复调度
  private readonly startingNextChatTopicIds: Set<string> = new Set();
  // info P0-B: steer 延续处理器 - 由上层注册，决定如何启动下一轮
  // info 未注册时入队的 steer 会在流完成后被丢弃并告警
  private steerContinuationHandler: SteerContinuationHandler | null = null;

  // info P1-F: 审批空闲超时定时器映射（topicId -> NodeJS.Timeout）
  // info 流进入 awaiting-approval 时启动，收到审批事件时重置，离开状态时清除
  // info 超时后自动 abort 流（reason: 'approval-idle-timeout'）
  private readonly approvalIdleTimers: Map<string, NodeJS.Timeout> = new Map();

  constructor(config: StreamManagerConfig | number = DEFAULT_MAX_BUFFER_CHUNKS) {
    // info 向后兼容：传入数字时作为 maxBufferChunks
    if (typeof config === 'number') {
      this.maxBufferChunks = config;
      this.backgroundMode = 'keep';
      this.gracePeriodMs = GRACE_PERIOD_MS;
      this.approvalIdleTimeoutMs = APPROVAL_IDLE_TIMEOUT_MS;
    } else {
      this.maxBufferChunks = config.maxBufferChunks ?? DEFAULT_MAX_BUFFER_CHUNKS;
      this.backgroundMode = config.backgroundMode ?? 'keep';
      this.gracePeriodMs = config.gracePeriodMs ?? GRACE_PERIOD_MS;
      this.approvalIdleTimeoutMs = config.approvalIdleTimeoutMs ?? APPROVAL_IDLE_TIMEOUT_MS;
      // info 注入 TraceStorageService - 启用每个流的自动 trace flush
      this.traceStorageService = config.traceStorageService;
    }
  }

  // info 创建新流 — 返回 ActiveStream 对象
  createStream(topicId: string, lifecycle: StreamLifecycle = chatStreamLifecycle): ActiveStream {
    // info 已存在则直接返回（幂等）
    const existing = this.activeStreams.get(topicId);
    if (existing) return existing;

    const stream: ActiveStream = {
      topicId,
      status: 'pending',
      executions: new Map(),
      listeners: new Map(),
      lifecycle,
    };
    // info 触发生命周期 onCreated 钩子
    lifecycle.onCreated?.(stream);
    this.activeStreams.set(topicId, stream);

    // info 注入 TraceFlushListener - 提供 traceStorageService 时自动注册
    // info 流终态（done/error/paused）时自动 flush trace span 到磁盘
    // info addListener 内部按 id 去重，重复注册安全（覆盖旧实例）
    if (this.traceStorageService) {
      const traceListener = new TraceFlushListener(topicId, this.traceStorageService);
      this.addListener(topicId, traceListener);
    }

    return stream;
  }

  // info 创建执行单元 — 绑定到指定 Topic
  createExecution(topicId: string, executionId: string): StreamExecution {
    const stream = this.createStream(topicId);
    // info 已存在则返回
    const existing = stream.executions.get(executionId);
    if (existing) {
      // info M9: 终态 execution 不复用 — 新轮次重建，避免复用旧 buffer/abortController
      // info 场景：审批通过后同 conversation 在宽限期内续接，复用 done 状态旧 execution 导致状态错乱
      if (
        existing.status === 'done' ||
        existing.status === 'error' ||
        existing.status === 'aborted'
      ) {
        stream.executions.delete(executionId);
      } else {
        return existing;
      }
    }

    // info P2-A: 创建流的根追踪 span
    const rootSpan = createRootSpan(topicId, { modelId: executionId });

    const execution: StreamExecution = {
      executionId,
      status: 'streaming',
      buffer: new StreamBuffer(this.maxBufferChunks),
      loopPromise: Promise.resolve(),
      abortController: new AbortController(),
      rootSpan,
    };
    stream.executions.set(executionId, execution);
    return execution;
  }

  // info 应用 turn 输入属性到指定执行单元的 root span
  // info 由调用方在请求构建完成后调用（dispatch/prepareDispatch 阶段）
  // info 设置 GenAI 输入属性：gen_ai.operation.name / gen_ai.conversation.id / inputs
  // info 流不存在或 execution 不存在时为 no-op；best-effort 不阻断流
  applyTurnInput(topicId: string, executionId: string, info: TurnInputInfo): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;
    const execution = stream.executions.get(executionId);
    if (!execution) return;
    const span = execution.rootSpan as StreamSpan | undefined;
    if (!span) return;
    applyTurnInputAttributes(span, info);
  }

  // info 注册监听器 - 含 late-attach 重放（M2: 使用 compact replay 合并连续 chunk）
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
    // info 已中止/已报错的执行单元不覆盖终态（aborted 由 abort() 或广播方维护）
    if (execution && execution.status !== 'aborted' && execution.status !== 'error') {
      execution.status = 'done';
      execution.finalMessage = payload.finalMessage;
      // info P2-A: 流正常完成时结束根 span（记录 success 状态）
      endRootSpan(execution, 'ok');
    }

    // info P0-E: 多 execution 聚合判定 — 单 exec 完成不终结 topic
    // info 仅当所有 execution 都到达终态（done/aborted/error）才把 topic 设为 done
    stream.status = this.computeTopicStatus(stream);

    // info P0-B: steer 链式调度 - 仅在干净 done 且有 pending steer 时调度延续
    // info error/aborted/awaiting-approval 不链式（由各自分支 dropPendingSteers 或保持队列）
    const chatChaining = stream.status === 'done' && this.hasPendingSteer(topicId);

    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onDone', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);
    this.cleanupDeadListeners(topicId);

    // info P0-B: 干净 done 时链式调度下一个 steer
    if (chatChaining) {
      this.scheduleNextChatTurn(topicId);
      return;
    }

    // info 终态且非链式时，根据生命周期决定清理策略
    if (!isLiveStatus(stream.status)) {
      // info 兄弟 exec 错误/中止导致 topic 非干净终态时，丢弃 steer 队列
      if (stream.status === 'error' || stream.status === 'aborted') {
        this.dropPendingSteers(topicId, stream.status);
      }
      this.runTerminalLifecycle(stream);
    }
  }

  // info 从 AiRuntimeError 提取结构化字段到 payload（多处调用统一复用）
  private enrichErrorPayload(payload: StreamErrorPayload): void {
    if (payload.error instanceof AiRuntimeError) {
      payload.errorCode = payload.error.code;
      payload.retryable = payload.error.retryable;
      payload.statusCode = payload.error.statusCode;
      payload.retryAfterMs = payload.error.retryAfterMs;
    }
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
      // info P2-A: 流出错时结束根 span（记录 error 状态和异常）
      endRootSpan(execution, 'error', payload.error);
    }
    // info P0-E: 错误优先级高于 done/aborted，但仍走聚合（其他 exec 可能仍在 streaming）
    stream.status = this.computeTopicStatus(stream, 'error');

    // info 从 AiRuntimeError 提取结构化字段填充到 payload
    this.enrichErrorPayload(payload);

    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onError', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);
    this.cleanupDeadListeners(topicId);

    // info P0-B: 错误终态时丢弃 steer 队列并运行生命周期清理
    if (!isLiveStatus(stream.status)) {
      this.dropPendingSteers(topicId, 'error');
      this.runTerminalLifecycle(stream);
    }
  }

  // info 推送暂停事件到所有监听器
  async broadcastPaused(topicId: string, payload: StreamDonePayload): Promise<void> {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 更新执行单元状态
    const execution = stream.executions.get(payload.executionId);
    if (execution) {
      execution.status = 'aborted';
      // info P2-A: 流暂停/中止时结束根 span（记录 aborted 状态）
      endRootSpan(execution, 'aborted');
    }
    // info P0-E: 多 execution 聚合判定
    stream.status = this.computeTopicStatus(stream, 'aborted');

    const dispatches: Promise<void>[] = [];
    for (const [, listener] of stream.listeners) {
      dispatches.push(this.safeDispatch(listener, 'onPaused', payload).catch(() => {}));
    }
    await Promise.allSettled(dispatches);
    this.cleanupDeadListeners(topicId);

    // info P0-B: 中止终态时丢弃 steer 队列并运行生命周期清理
    // info 中止不是干净 steer-yield，丢弃队列（用户行可重发）
    if (!isLiveStatus(stream.status)) {
      this.dropPendingSteers(topicId, 'aborted');
      this.runTerminalLifecycle(stream);
    }
  }

  // ── P0-B: Steer 继续队列 ────────────────────────────────────────
  // info 用户在流运行中发送的后续消息入队，当前流完成后自动调度下一个
  // info 对 Agent Session：调用方应直接使用 AgentSessionRuntimeService.enqueueUserMessage
  // info   其 pendingTurns 有完整消费者链路；StreamManager 层的 steer 队列仅用于 Edge AI
  // info 对 Edge AI：通过 enqueuePendingSteer 入队，broadcastDone 触发 scheduleNextChatTurn

  // info 注册 steer 延续处理器 - 由上层在初始化时调用
  // info handler 决定如何启动下一轮（从 userMessageId 取回消息内容并调度）
  setSteerContinuationHandler(handler: SteerContinuationHandler | null): void {
    this.steerContinuationHandler = handler;
  }

  // info 检查是否有待处理的 steer - 供 Provider 的 steer-yield 停止条件读取
  hasPendingSteer(topicId: string): boolean {
    return (this.pendingSteers.get(topicId)?.length ?? 0) > 0;
  }

  // info 入队 steer 用户消息 - 由 Provider 在流运行中调用
  // info 根据当前流状态决定立即调度或等待当前流完成
  enqueuePendingSteer(topicId: string, userMessageId: string, reasoningEffort?: string): void {
    // info 流可能已在 prepareDispatch 与此调用之间进入终态（dispatch 锁不覆盖此回调）
    // info 以 activeStreams 上的权威 status 为准：
    // info   • 活跃（pending/streaming）-> 入队，当前流在步骤边界让出后由 broadcastDone 链式调度
    // info   • done / 无流 -> 入队并立即调度（inter-turn drain 竞态，空闲 topic 即新轮次）
    // info   • awaiting-approval -> 入队但不调度，审批通过后的延续会消费它
    // info   • aborted / error -> 丢弃（已持久化的用户行可重发）
    const status = this.activeStreams.get(topicId)?.status;
    if (status && isLiveStatus(status)) {
      this.appendPendingSteer(topicId, userMessageId, reasoningEffort);
      return;
    }
    if (status === 'aborted' || status === 'error') {
      aiLogger.warn(
        `[StreamManager] steer 落在非干净终态后 - 丢弃（用户行可重发）`,
        { topicId, userMessageId, terminal: status },
      );
      return;
    }
    this.appendPendingSteer(topicId, userMessageId, reasoningEffort);
    // info awaiting-approval 不立即调度，等审批通过后的延续消费
    if (status !== 'awaiting-approval') this.scheduleNextChatTurn(topicId);
  }

  // info 清理 steer 队列 - 在 abort/error 终态时调用
  // info 被丢弃的用户消息行保留在历史中供用户重发
  dropPendingSteers(topicId: string, reason: 'aborted' | 'error' = 'aborted'): void {
    const dropped = this.pendingSteers.get(topicId);
    if (dropped?.length) {
      aiLogger.warn(`[StreamManager] 丢弃未处理的 steer 队列`, {
        topicId,
        reason,
        droppedIds: dropped.map((item) => item.userMessageId),
      });
    }
    this.pendingSteers.delete(topicId);
  }

  // info 私有：追加 steer 到队列
  private appendPendingSteer(
    topicId: string,
    userMessageId: string,
    reasoningEffort?: string,
  ): void {
    const queue = this.pendingSteers.get(topicId);
    const item: PendingSteerItem = { userMessageId, reasoningEffort };
    if (queue) queue.push(item);
    else this.pendingSteers.set(topicId, [item]);
  }

  // info 私有：调度下一个 steer 延续 - 去重 + microtask 延迟
  // info 防止同一 topic 在一个微任务批次内被重复调度
  private scheduleNextChatTurn(topicId: string): void {
    if (this.startingNextChatTopicIds.has(topicId)) return;
    this.startingNextChatTopicIds.add(topicId);
    queueMicrotask(() => {
      void this.startNextChatTurn(topicId)
        .catch((error) => {
          aiLogger.error(`[StreamManager] steer 延续启动失败`, { topicId, error });
        })
        .finally(() => this.startingNextChatTopicIds.delete(topicId));
    });
  }

  // info 私有：启动下一个 steer 延续
  // info 从队列头取出 steer，通过 steerContinuationHandler 启动新一轮
  private async startNextChatTurn(topicId: string): Promise<void> {
    const queue = this.pendingSteers.get(topicId);
    const pending = queue?.[0];
    if (!pending) {
      this.pendingSteers.delete(topicId);
      return;
    }

    const previous = this.activeStreams.get(topicId);
    // info 仍有活跃流时不调度 - 等其终态回调驱动
    if (previous && isLiveStatus(previous.status)) return;

    // info 确认消费队列头
    queue.shift();
    if (queue.length === 0) this.pendingSteers.delete(topicId);

    if (!this.steerContinuationHandler) {
      aiLogger.warn(
        `[StreamManager] 无 steer 延续处理器，丢弃 steer`,
        { topicId, userMessageId: pending.userMessageId },
      );
      return;
    }

    // info D10: 捕获渲染端 listener（对齐 cherry carried renderer listeners）
    // info 仅携带 ipc listener，persistence/sse/channel 由续跑轮 prepareDispatch 重建
    const carriedListeners = previous
      ? [...previous.listeners.values()].filter(
          (listener) => listener.kind === 'ipc',
        )
      : undefined;

    // info D10: 旧流已落非 live 终态，先 evict 再启动续跑
    // info createStream 幂等会返回 done 状态旧流，必须先清（对齐 cherry evictStream）
    // info evict 不走 lifecycle.onTerminal（对齐 cherry），宽限期定时器一并清理
    if (previous) {
      this.evictStreamImmediately(topicId);
    }

    try {
      await this.steerContinuationHandler(
        topicId,
        pending.userMessageId,
        pending.reasoningEffort,
        carriedListeners,
      );
    } catch (error) {
      // info 延续启动失败（消息被删 / 无默认模型 / 锁冲突等）
      // info 不重新入队，避免重试循环（失败会再失败）
      aiLogger.error(`[StreamManager] steer 延续启动异常`, {
        topicId,
        userMessageId: pending.userMessageId,
        error,
      });
      if (previous) {
        this.failChatContinuation(
          previous,
          pending.userMessageId,
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
  }

  // info 私有：steer 链失败处理 - 通知 listener 并写入终态
  // info 跳过 persistence listener（延续轮次未真正开启）
  private failChatContinuation(
    previous: ActiveStream,
    userMessageId: string,
    error: Error,
  ): void {
    const payload: StreamErrorPayload = {
      topicId: previous.topicId,
      executionId: 'steer-continuation',
      error,
    };
    // info 从 AiRuntimeError 提取结构化字段
    this.enrichErrorPayload(payload);
    for (const [, listener] of previous.listeners) {
      if (listener.kind === 'persistence') continue;
      try {
        const result = listener.onError(payload);
        if (result instanceof Promise) {
          result.catch((err) => {
            aiLogger.warn(
              `[StreamManager] failChatContinuation listener 抛出异常`,
              { topicId: previous.topicId, userMessageId, err: String(err) },
            );
          });
        }
      } catch (err) {
        aiLogger.warn(
          `[StreamManager] failChatContinuation listener 抛出异常`,
          { topicId: previous.topicId, userMessageId, err: String(err) },
        );
      }
    }
    previous.status = 'error';
    previous.lifecycle?.onTerminal?.(previous);
    this.dropPendingSteers(previous.topicId, 'error');
  }

  // info 中止流（带原因字符串，用于区分用户取消/超时/关机等场景）
  // info 对 Agent Session topic：若 StreamManager 无活跃流，委托给 runtime 中止 pendingTurns
  abort(topicId: string, reason: string = 'user-requested'): void {
    const stream = this.activeStreams.get(topicId);
    // info M1: awaiting-approval 亦视为可中止状态，用户停止审批等待中的流时同样生效
    if (
      !stream ||
      !(isLiveStatus(stream.status) || stream.status === 'awaiting-approval')
    ) {
      // info Agent Session 的 steer 由 runtime.pendingTurns 管理，此处委托中止
      if (isAgentSessionTopic(topicId)) {
        void this.abortAgentSessionPendingTurns(topicId, reason);
      }
      return;
    }

    aiLogger.info(`[StreamManager] 中止流`, { topicId, reason });
    for (const [, execution] of stream.executions) {
      if (
        execution.status === 'streaming' ||
        execution.status === 'awaiting-approval'
      ) {
        execution.status = 'aborted';
        execution.abortController.abort(reason);
      }
    }
    // info 同步翻转 status 为 aborted，避免 steer 在 onPaused 异步回调窗口期内误读为活跃
    stream.status = 'aborted';

    // info P1-F: 中止时清除审批空闲定时器（避免定时器在流清除后触发）
    // info approval-idle-timeout 自身触发 abort 时 reason 不同，定时器已在触发回调中清除
    if (reason !== 'approval-idle-timeout') {
      this.clearApprovalIdleTimeout(topicId);
    }

    // info B-P1-5: 中止时同步拒绝该 topic 挂起的审批条目，前端审批卡片即时失效
    // info 否则条目残留至超时（60s）才自动拒绝，期间用户批准会触发已中止的恢复流
    // info 动态 import 避免循环依赖（approvalRegistry 位于 core/tools）
    void import('../tools')
      .then(({ getApprovalRegistry }) => {
        getApprovalRegistry().abort(topicId, reason);
      })
      .catch((err: unknown) => {
        aiLogger.warn(
          `[StreamManager] 中止审批条目失败（不阻塞）: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }

  // info 私有：委托 AgentSessionRuntimeService 中止 pendingTurns
  // info 动态 import 避免循环依赖
  private async abortAgentSessionPendingTurns(topicId: string, reason: string): Promise<void> {
    try {
      const sessionId = extractAgentSessionId(topicId);
      const { getAgentSessionRuntimeService } = await import(
        '../../agentSession/AgentSessionRuntimeService'
      );
      getAgentSessionRuntimeService().abortPendingTurn(sessionId, reason);
    } catch (err) {
      aiLogger.warn(`[StreamManager] 委托中止 Agent Session pendingTurns 失败`, {
        topicId,
        reason,
        err: String(err),
      });
    }
  }

  // info 优雅停机 — 等待所有活跃流完成后退出
  async onStop(): Promise<void> {
    // info 中止所有活跃流（app-shutdown 原因）
    for (const [topicId] of this.activeStreams) {
      this.abort(topicId, 'app-shutdown');
    }

    // info P1-F: 清除所有审批空闲定时器，防止停机后触发
    for (const [topicId] of this.approvalIdleTimers) {
      this.clearApprovalIdleTimeout(topicId);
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

    // info P1-F: 进入/续期 awaiting-approval 时（重）启动空闲超时定时器
    // info 每次新的审批请求都视为"活动"，重置 2 小时倒计时
    this.scheduleApprovalIdleTimeout(topicId);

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
    // info 从 AiRuntimeError 提取结构化字段
    this.enrichErrorPayload(payload);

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

    // info P0-C: 检查生命周期是否支持 attach
    // info prompt 流（canAttach=false）直接返回 not-found，不暴露内部状态
    const lifecycle = stream.lifecycle ?? chatStreamLifecycle;
    if (!lifecycle.canAttach) {
      return { status: 'not-found' };
    }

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

  // info ============ 统一路由架构扩展 ============

  // info 检测指定 topic 是否有活跃流
  // info streaming/awaiting-approval 状态视为活跃
  // info pending 不算活跃 — unifiedStreamChat 先 addListener（createStream 产生 pending 流）
  // info   再 dispatch，若 pending 算活跃则 edge 首轮消息会误入 steer enqueue-only 分支
  hasLiveStream(topicId: string): boolean {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return false;
    return (
      stream.status === 'streaming' || stream.status === 'awaiting-approval'
    );
  }

  // info 统一发送 - 注册 listeners + 创建 execution + 调用 model.start
  // info 由 dispatchStreamRequest 在 prepareDispatch 后调用
  send(input: SendInput): SendResult {
    const { topicId, models, listeners, lifecycle } = input;

    // info P1-D: 如果传入了 lifecycle，先确保流使用该生命周期策略
    // info 流不存在时创建（使用传入的 lifecycle）；已存在则保留原 lifecycle 不覆盖
    if (lifecycle) {
      this.createStream(topicId, lifecycle);
    }

    // info 注册额外 listeners
    if (listeners) {
      for (const listener of listeners) {
        this.addListener(topicId, listener);
      }
    }

    // info models 为空表示 enqueue-only steer 分支
    if (models.length === 0) {
      aiLogger.info(
        `[StreamManager] send: enqueue-only steer, topicId=${topicId}`,
      );
      return { mode: 'enqueued', executionIds: [] };
    }

    // info 为每个 model 创建 execution 并启动
    const executionIds: string[] = [];
    for (const model of models) {
      // info 创建执行单元
      const execution = this.createExecution(topicId, model.executionId);
      executionIds.push(model.executionId);

      // info 关联 abortController - model 的 abort 传播到 execution
      if (model.abortController) {
        const modelAbort = model.abortController;
        const execAbort = execution.abortController;
        modelAbort.signal.addEventListener(
          'abort',
          () => {
            if (!execAbort.signal.aborted) {
              execAbort.abort('model-abort');
            }
          },
          { once: true },
        );
        // info 反向关联 - execution 的 abort（用户停止/超时）传播到 model 的底层请求
        // info 修复：Edge/Agent 路径此前只做 model→execution 单向关联,abort() 无法取消 LLM 请求
        execAbort.signal.addEventListener(
          'abort',
          () => {
            if (!modelAbort.signal.aborted) {
              modelAbort.abort('execution-abort');
            }
          },
          { once: true },
        );
      }

      // info 启动 model.start 获取 loopPromise
      const loopPromise = model.start().catch((error) => {
        aiLogger.error(
          `[StreamManager] model.start 异常: topicId=${topicId}, executionId=${model.executionId}, ` +
            `error=${error instanceof Error ? error.message : String(error)}`,
        );
      });
      this.setLoopPromise(topicId, model.executionId, loopPromise);
    }

    // info 更新流状态为 streaming
    this.updateStatus(topicId, 'streaming');

    aiLogger.info(
      `[StreamManager] send: 启动 ${models.length} 个执行单元, topicId=${topicId}`,
    );

    return { mode: 'started', executionIds };
  }

  // info P0-C: 一次性 prompt 流 - 用于翻译 / 命名 / 摘要等主进程内部场景
  // info 不广播到渲染进程（shouldBroadcast=false）
  // info 完成后立即清除（shouldEvictImmediately=true）
  // info 不支持 late-attach（canAttach=false）
  // info caller 通过 broadcastChunk/broadcastDone 推送事件，StreamManager 不负责调用 model
  streamPrompt(input: {
    // info 会话主题标识（synthetic topicId，不与对话 topic 冲突）
    topicId: string;
    // info prompt 内容（caller 用于自行调用 model）
    prompt: string;
    // info 模型标识 / 执行单元 ID
    modelId: string;
    // info 监听器（可选，主进程内部消费 chunk）
    listeners?: StreamListener[];
    // info 外部中止信号（关联到 execution 的 abortController）
    signal?: AbortSignal;
  }): SendResult {
    const { topicId, modelId, listeners, signal } = input;

    // info 创建流，使用 promptStreamLifecycle（立即清除 / 不支持 attach）
    const stream = this.createStream(topicId, promptStreamLifecycle);

    // info 创建执行单元
    const execution = this.createExecution(topicId, modelId);

    // info 关联外部中止信号到 execution 的 abortController
    if (signal) {
      const execAbort = execution.abortController;
      // info 已中止则同步传播
      if (signal.aborted) {
        execAbort.abort('external-signal-already-aborted');
      } else {
        signal.addEventListener('abort', () => {
          if (!execAbort.signal.aborted) {
            execAbort.abort('external-signal-aborted');
          }
        }, { once: true });
      }
    }

    // info 注册额外 listeners（prompt 流的 listener 通常是主进程内部消费者）
    if (listeners) {
      for (const listener of listeners) {
        stream.listeners.set(listener.id, listener);
      }
    }

    // info 更新流状态为 streaming
    stream.status = 'streaming';

    aiLogger.info(
      `[StreamManager] streamPrompt: 启动一次性 prompt 流, topicId=${topicId}, modelId=${modelId}`,
    );

    return { mode: 'started', executionIds: [modelId] };
  }

  // info ============ P2-B: Agent 运行时 turn 管理 ============

  // info P2-B: 启动 Agent 运行时 turn
  // info 接收 listener 参数（可选，主进程发起时无 renderer）
  // info 携带现有流的非持久化监听器，清除旧流后启动新流
  startRuntimeTurn(input: StartRuntimeTurnInput): SendResult {
    const existing = this.activeStreams.get(input.topicId);

    // info 收集现有流的非持久化监听器（carry forward）
    // info 持久化监听器属于旧轮次，不应携带到新 turn
    const carriedListeners: StreamListener[] = existing
      ? [...existing.listeners.values()].filter(
          (listener) => listener.kind !== 'persistence',
        )
      : [];

    // info 清除现有流（中止 + 立即删除，不等待宽限期）
    if (existing) {
      this.evictStreamImmediately(input.topicId);
    }

    // info 构造 PreparedModel 并调用 send 启动新流
    const model: PreparedModel = {
      modelId: input.executionId,
      executionId: input.executionId,
      start: input.start,
      abortController: input.abortController,
      rootSpan: input.rootSpan,
    };

    const allListeners = [...carriedListeners, ...(input.listeners ?? [])];

    return this.send({
      topicId: input.topicId,
      models: [model],
      listeners: allListeners,
    });
  }

  // info P2-B: 暂停运行时流 turn
  // info 暂停当前流但不终止，保留状态供恢复
  // info 中止所有 streaming 状态的 execution，设置 topic 状态为 aborted
  // info 返回 true 表示成功暂停，false 表示流不存在或不活跃
  pauseRuntimeTurn(topicId: string, reason: string): boolean {
    const stream = this.activeStreams.get(topicId);
    if (!stream || !isLiveStatus(stream.status)) return false;

    aiLogger.info(`[StreamManager] 暂停运行时流 turn`, { topicId, reason });

    // info 中止所有 streaming 状态的 execution
    for (const [, execution] of stream.executions) {
      if (execution.status === 'streaming') {
        execution.status = 'aborted';
        execution.abortController.abort(reason);
      }
    }

    // info 同步翻转 topic 状态为 aborted
    stream.status = 'aborted';
    return true;
  }

  // info P2-B: 终止链式 turn 保持存活时的错误终止
  // info 场景：链式 turn（steer continuation）保持存活时出错，需终止流
  // info 通知非持久化监听器错误，清理 pending steers，运行终态生命周期
  terminateHeldTopicStream(
    topicId: string,
    executionId: string | undefined,
    error: Error,
  ): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 构造错误载荷
    const payload: StreamErrorPayload = {
      topicId,
      executionId: executionId ?? 'default',
      error,
    };
    // info 从 AiRuntimeError 提取结构化字段
    this.enrichErrorPayload(payload);

    // info 通知所有非持久化监听器（持久化监听器跳过，避免循环）
    for (const [, listener] of stream.listeners) {
      if (listener.kind === 'persistence') continue;
      try {
        const result = listener.onError(payload);
        if (result instanceof Promise) {
          result.catch((err) => {
            aiLogger.warn(
              `[StreamManager] terminateHeldTopicStream listener 抛出异常: ` +
                `${err instanceof Error ? err.message : String(err)}`,
            );
          });
        }
      } catch (err) {
        aiLogger.warn(
          `[StreamManager] terminateHeldTopicStream listener 抛出异常: ` +
            `${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    // info 结束所有 execution 的根 span
    for (const [, execution] of stream.executions) {
      endRootSpan(execution, 'error', error);
    }

    // info 清理 pending steers
    this.dropPendingSteers(topicId, 'error');

    // info 设置流状态为 error 并运行终态生命周期
    stream.status = 'error';
    this.runTerminalLifecycle(stream);
  }

  // info P2-B: 立即清除流（不等待宽限期）
  // info 用于 startRuntimeTurn 中清除旧流，避免新旧流共存
  private evictStreamImmediately(topicId: string): void {
    const stream = this.activeStreams.get(topicId);
    if (!stream) return;

    // info 中止所有 execution
    for (const [, execution] of stream.executions) {
      if (execution.status === 'streaming' || execution.status === 'pending') {
        execution.status = 'aborted';
        execution.abortController.abort('evicted-for-runtime-turn');
      }
      // info 结束根 span（幂等）
      endRootSpan(execution, 'aborted');
    }

    // info 清除审批空闲定时器
    this.clearApprovalIdleTimeout(topicId);

    // info 立即从 activeStreams 移除
    this.activeStreams.delete(topicId);
  }

  // info 统一调度入口 - 选择 Provider + prepareDispatch + send
  // info 由 unifiedStreamChat handler 调用
  // info 使用 withDispatchLock 按 topicId 串行化，防止同一 topic 并发调度竞态
  async dispatch(
    subscriber: StreamListener,
    req: UnifiedStreamRequest,
  ): Promise<DispatchStreamResult> {
    // info 动态 import 避免循环依赖
    const { dispatchStreamRequest } = await import('./context/dispatch');
    // info 加锁串行化同一 topicId 的调度，避免并发 dispatch 竞态
    return this.withDispatchLock(req.topicId, () =>
      dispatchStreamRequest(this, subscriber, req),
    );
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

  // info P1-F: 启动/重置审批空闲超时定时器
  // info 流进入 awaiting-approval 或收到新的审批事件时调用
  // info 超时后直接 abort 所有 execution 的 abortController 并翻转状态（不经过 abort()，
  //   因为 abort() 不处理 awaiting-approval 状态），reason 标记为 'approval-idle-timeout'
  // info 测试场景下可通过 approvalIdleTimeoutMs 配置项注入更短超时
  private scheduleApprovalIdleTimeout(topicId: string): void {
    // info 先清除已有定时器（重置倒计时）
    this.clearApprovalIdleTimeout(topicId);

    const timeoutMs = this.approvalIdleTimeoutMs;
    const timer = setTimeout(() => {
      const stream = this.activeStreams.get(topicId);
      // info 双重校验：流仍存在且仍处于 awaiting-approval 才触发
      if (stream && stream.status === 'awaiting-approval') {
        aiLogger.warn(
          `[StreamManager] 审批空闲超时，自动中止流: topic=${topicId}`,
        );
        // info 先从映射移除（避免回调内重复删除）
        this.approvalIdleTimers.delete(topicId);
        // info 直接 abort 所有 execution 的 abortController（awaiting-approval 状态下
        //   abort() 会跳过，这里绕过 abort() 直接操作）
        for (const [, execution] of stream.executions) {
          if (execution.status === 'awaiting-approval' || execution.status === 'streaming') {
            execution.status = 'aborted';
            execution.abortController.abort('approval-idle-timeout');
          }
        }
        // info 翻转 topic 状态为 aborted
        stream.status = 'aborted';
        // info 触发终态生命周期清理（含 dropPendingSteers / onTerminal / 宽限期清除）
        this.dropPendingSteers(topicId, 'aborted');
        this.runTerminalLifecycle(stream);
      } else {
        // info 流已离开 awaiting-approval 或已被清除，仅移除定时器记录
        this.approvalIdleTimers.delete(topicId);
      }
    }, timeoutMs);
    // info unref 防止定时器阻止进程退出
    timer.unref?.();
    this.approvalIdleTimers.set(topicId, timer);
  }

  // info P1-F: 清除审批空闲超时定时器
  // info 流离开 awaiting-approval（resume/abort/done/error）时调用
  private clearApprovalIdleTimeout(topicId: string): void {
    const timer = this.approvalIdleTimers.get(topicId);
    if (timer) {
      clearTimeout(timer);
      this.approvalIdleTimers.delete(topicId);
    }
  }

  // info P0-C: 运行终态生命周期 - 触发 onTerminal 钩子并按策略清理
  // info prompt 流：立即清除（shouldEvictImmediately=true）
  // info chat 流：延迟清除（gracePeriodMs 宽限期，给重连留时间）
  private runTerminalLifecycle(stream: ActiveStream): void {
    // info P1-F: 终态时清除审批空闲定时器（无论何种终态）
    this.clearApprovalIdleTimeout(stream.topicId);

    const lifecycle = stream.lifecycle ?? chatStreamLifecycle;
    // info 触发 onTerminal 钩子（同步）
    lifecycle.onTerminal?.(stream);

    // info 立即清除（prompt 流）
    if (lifecycle.shouldEvictImmediately) {
      if (this.activeStreams.get(stream.topicId) === stream) {
        this.activeStreams.delete(stream.topicId);
      }
      return;
    }

    // info 延迟清除（chat 流）- 宽限期后移除，给 late-attach 留时间
    const timer = setTimeout(() => {
      if (this.activeStreams.get(stream.topicId) === stream) {
        this.activeStreams.delete(stream.topicId);
        aiLogger.info(
          `[StreamManager] 生命周期宽限期清除流: topic=${stream.topicId}`,
        );
      }
    }, lifecycle.gracePeriodMs);
    timer.unref?.();
  }
}

// info TD4: buildCompactReplay 已迁移至 ./compactReplay.ts（独立工具模块）
// info StreamManager.ts 通过 import { buildCompactReplay } from './compactReplay' 引用
