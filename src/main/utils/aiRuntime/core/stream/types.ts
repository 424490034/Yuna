// info F15-流管理与多播增强 — 核心类型定义
// info 定义 StreamListener、StreamChunkPayload、StreamExecution、ActiveStream

import type { ModelMessage } from 'ai';
import type { StreamBuffer } from './StreamBuffer';
import type { StreamLifecycle } from './lifecycle/StreamLifecycle';

// info 流 chunk 类型 — 匹配 adaptChatStream 输出的 SSE 事件
// info tool-exec-* 为工具执行进度（FFmpeg/Pandoc），经流式旁路广播（不进 formatSseEvent）
export type ChatChunk =
  | { type: 'text-delta'; content: string }
  | { type: 'think'; content: string }
  | { type: 'tool-call'; toolName: string; args: Record<string, unknown> }
  | { type: 'tool-result'; toolName: string; result: unknown }
  | { type: 'tool-error'; toolName: string; toolCallId?: string; error: unknown }
  | { type: 'tool-approval-request'; approvalId: string; toolCallId: string; toolName: string; providerMetadata?: Record<string, unknown> }
  | { type: 'token-usage'; inputTokens: number; outputTokens: number; cachedTokens: number; reasoningTokens: number; totalTokens: number }
  | { type: 'tool-exec-start'; toolName: string; title?: string }
  | { type: 'tool-exec-progress'; toolName: string; progress: { percent?: number; timemark?: string; fps?: number; kbps?: number; targetSizeKb?: number; stage?: string } }
  | { type: 'tool-exec-log'; toolName: string; level: string; message: string }
  | { type: 'tool-exec-end'; toolName: string; status: string; message?: string }
  // info 工具输入流式 part 声明 - 渲染端据此建立 part 容器以应用后续 delta
  // info partId 可选 - 用于合并回放时精确匹配同一 part 的 delta
  | { type: 'tool-input-start'; toolCallId: string; partId?: string }
  // info 工具输入流式增量 - 累积合并到对应 tool-input-start 声明的 part
  // info partId 可选 - 与 tool-input-start 的 partId 配对匹配
  | { type: 'tool-input-delta'; toolCallId: string; inputTextDelta: string; partId?: string }
  | { type: 'done'; finishReason: string }
  | {
      type: 'error';
      message: string;
      code: string;
      /** HTTP 状态码（如 429/401/503） */
      statusCode?: number;
      /** 是否可重试 */
      retryable?: boolean;
      /** 服务器建议重试等待（ms） */
      retryAfterMs?: number;
      /** 上游原始错误详情（透传到界面供用户展开，与日志同口径） */
      detail?: string;
      /** provider 原始错误码（流内错误帧的 code/type） */
      errorCode?: string;
      /** Google RPC 状态名（如 RESOURCE_EXHAUSTED） */
      errorStatus?: string;
      /** Google RPC 详情数组（结构化配额细分） */
      rpcDetails?: unknown[];
      /** 上游响应头（x-should-retry 等） */
      headers?: Headers;
    }
  | { type: 'compact'; status: 'start' | 'complete' | 'error'; summarizedMessageCount?: number; summaryPreview?: string; error?: string };

// info 流 chunk 广播载荷
export interface StreamChunkPayload {
  // info 会话标识（conversationId）
  topicId: string;
  // info 执行单元标识（用于多模型并行，当前为 'default'）
  executionId: string;
  // info chunk 数据
  chunk: ChatChunk;
}

// info 流完成载荷
export interface StreamDonePayload {
  topicId: string;
  executionId: string;
  // info 最终消息（AI 回复的完整 ModelMessage）
  finalMessage: ModelMessage;
}

// info 流错误载荷
export interface StreamErrorPayload {
  topicId: string;
  executionId: string;
  error: Error;
  // info 错误码（AiRuntimeError.code，如 AIRUNTIME_RATE_LIMITED）
  errorCode?: string;
  // info HTTP 状态码
  statusCode?: number;
  // info 是否可重试
  retryable?: boolean;
  // info 服务器建议重试等待（ms）
  retryAfterMs?: number;
}

// info 流状态枚举
// info F36 新增 awaiting-approval：工具审批暂停期间流保持此状态
// info 缓冲策略：awaiting-approval 期间保留缓冲区（late-attach 重放可能需要），恢复后继续追加
export type StreamStatus = 'pending' | 'streaming' | 'done' | 'error' | 'aborted' | 'awaiting-approval';

// info 流监听器接口
// info 每个活跃流可注册多个 Listener，实现扇出广播
// info TD2: Listener 类型枚举 — 显式契约，替代 ID 前缀匹配
// info 'persistence' = 持久化监听器（broadcastTopicError 时跳过，避免循环）
// info 'sse' = SSE 响应流监听器（nodeServer POST 接口）
// info 'ipc' = IPC WebContents 监听器（转发到渲染进程）
// info 'channel' = IM 渠道监听器（流式分发到 Discord/Slack/飞书等）
// info 新增 Listener 类型时需扩展此联合
export type ListenerKind = 'persistence' | 'sse' | 'ipc' | 'channel';

export interface StreamListener {
  // info 唯一标识（用于去重和日志）
  readonly id: string;

  // info TD2: Listener 类型 — 显式契约，替代 ID 前缀匹配
  // info broadcastTopicError 据此跳过 persistence listener，避免循环触发持久化失败回调
  readonly kind: ListenerKind;

  // info chunk 回调 — 每个流 chunk 触发
  onChunk(payload: StreamChunkPayload): void;

  // info 流正常完成
  onDone(payload: StreamDonePayload): void | Promise<void>;

  // info 流暂停 / 中止（abort / 优雅停机）
  onPaused(payload: StreamDonePayload): void | Promise<void>;

  // info 流错误
  onError(payload: StreamErrorPayload): void | Promise<void>;

  // info 是否存活 — 返回 false 时自动清理此 Listener
  isAlive(): boolean;
}

// info 流执行单元
// info 每个模型执行对应一个 StreamExecution
export interface StreamExecution {
  // info 执行单元标识
  executionId: string;
  // info 执行状态
  status: StreamStatus;
  // info chunk 缓冲区（支持 late-attach 重放）
  buffer: StreamBuffer;
  // info 执行循环 Promise（await 等待流完成）
  loopPromise: Promise<void>;
  // info 中止控制器
  abortController: AbortController;
  // info 最终消息（流完成后填充）
  finalMessage?: ModelMessage;
  // info F36 新增：审批等待标记 — 为 true 时流暂停等待用户审批
  // info 缓冲策略：不清空缓冲区，保留供 late-attach 重放；resumeStream 后继续追加
  awaitingApproval?: boolean;
  // info A12: 错误对象（流出错时填充，供 attach 跨窗口重连时返回）
  error?: Error;
  // info P2-A: 流的根追踪 span（轻量级抽象，未来可接入 OTel）
  // info 使用 unknown 类型避免强依赖 OTel 库，由流式执行链内部管理生命周期
  rootSpan?: unknown;
}

// info 活跃流
// info 一个 Topic（conversationId）对应一个 ActiveStream
export interface ActiveStream {
  // info 会话标识
  topicId: string;
  // info 流整体状态
  status: StreamStatus;
  // info 执行单元映射（executionId → StreamExecution）
  executions: Map<string, StreamExecution>;
  // info 监听器映射（listenerId → StreamListener）
  listeners: Map<string, StreamListener>;
  // info F1: 流创建者 webContents.id - 用于 attach 端点归属校验，防止 IDOR
  // info 由 streamOpen 显式设置，attach 时校验 caller webContents.id 与此一致
  // info undefined 表示未设置（向后兼容，不校验）
  creatorWebContentsId?: number;
  // info 流生命周期策略 - 决定广播 / 清理 / attach 行为
  // info undefined 时按对话流（chat）语义处理（向后兼容）
  lifecycle?: StreamLifecycle;
}

// info A11: inspect 诊断快照类型 — 只读视图，诊断/调试/测试用
// info 零侵入：不暴露可变内部状态，所有字段 readonly
export interface ExecutionSnapshot {
  // info 执行单元标识
  readonly executionId: string;
  // info 执行状态
  readonly status: StreamStatus;
  // info 中止信号（observer-only，不应通过此信号 abort）
  readonly abortSignal: AbortSignal;
  // info 缓冲区当前 chunk 数
  readonly bufferedChunkCount: number;
  // info 因缓冲区溢出被丢弃的 chunk 总数
  readonly droppedChunks: number;
  // info 最终消息（流完成后填充）
  readonly finalMessage?: ModelMessage;
  // info 审批等待标记
  readonly awaitingApproval?: boolean;
}

// info A11: Topic 级诊断快照
export interface TopicSnapshot {
  // info 会话标识
  readonly topicId: string;
  // info 流整体状态
  readonly status: StreamStatus;
  // info 是否多模型并行（executions.size > 1）
  readonly isMultiModel: boolean;
  // info 监听器 ID 列表
  readonly listenerIds: readonly string[];
  // info 执行单元快照列表
  readonly executions: readonly ExecutionSnapshot[];
}

// info A12: attach 跨窗口重连结果
// info 调用方根据 status 分支处理：终态返回 finalMessages/error，活跃态返回 bufferedChunks 供重放
export type AttachResult =
  // info 流不存在
  | { status: 'not-found' }
  // info 成功附加到活跃流，返回缓冲区快照（调用方负责重放）
  | {
      status: 'attached';
      // info 缓冲区 chunk 快照（已 compact 合并）
      bufferedChunks: StreamChunkPayload[];
      // info 缓冲区溢出丢失的总 chunk 数
      droppedChunks: number;
    }
  // info 流已完成，返回所有 execution 的 finalMessage
  | { status: 'done'; finalMessages: ModelMessage[] }
  // info 流已暂停（aborted），返回所有 execution 的 finalMessage
  | { status: 'paused'; finalMessages: ModelMessage[] }
  // info 流已出错，返回首个 execution 的错误
  | { status: 'error'; error?: Error };
