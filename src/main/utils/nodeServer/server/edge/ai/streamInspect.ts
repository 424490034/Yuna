// info TD6+S1: Edge AI 流诊断与跨窗口重连 — 从 streamChat.ts 拆分
// info inspect: 返回指定 topic 的只读快照（开发调试 / 线上诊断 / 测试断言）
// info attach: 跨窗口重连，新窗口附加到活跃流并返回缓冲区快照
// info 区别于 streamOpen（创建新流）：attach 复用现有流，不重新发起模型调用

import type { ModelMessage } from 'ai';
import { IpcWebContentsListener } from '../../../../aiRuntime/core/stream/listeners/IpcWebContentsListener';
import { getStreamManager } from '../../../../aiRuntime/core/stream';
import type {
  StreamChunkPayload,
  StreamStatus,
  TopicSnapshot,
  ExecutionSnapshot,
  AttachResult,
} from '../../../../aiRuntime/core/stream/types';
import { serializeError } from '../../../../ai/errors/serializeError';
import { aiLogger } from '../../../../logger';

// info 可序列化的执行单元快照 — 移除不可序列化的 abortSignal 字段
// info 用于 inspect 端点 IPC 传输，保留所有诊断必要字段
export interface SerializableExecutionSnapshot {
  // info 执行单元标识
  readonly executionId: string;
  // info 执行状态
  readonly status: StreamStatus;
  // info 缓冲区当前 chunk 数
  readonly bufferedChunkCount: number;
  // info 因缓冲区溢出被丢弃的 chunk 总数
  readonly droppedChunks: number;
  // info 最终消息（流完成后填充）
  readonly finalMessage?: ModelMessage;
  // info 审批等待标记
  readonly awaitingApproval?: boolean;
}

// info 可序列化的 Topic 快照 — 移除不可序列化的 abortSignal
export interface SerializableTopicSnapshot {
  // info 会话标识
  readonly topicId: string;
  // info 流整体状态
  readonly status: StreamStatus;
  // info 是否多模型并行（executions.size > 1）
  readonly isMultiModel: boolean;
  // info 监听器 ID 列表
  readonly listenerIds: readonly string[];
  // info 执行单元快照列表
  readonly executions: readonly SerializableExecutionSnapshot[];
}

// info F2: 安全脱敏后的错误信息 — 仅保留业务字段，移除诊断字段
// info 移除字段：stack / responseBody / requestBodyValues / url / responseHeaders
// info 保留字段：name / message / cause / statusCode / isRetryable / errorCode 等
export interface SafeStreamError {
  // info 错误名称
  readonly name: string | null;
  // info 错误消息
  readonly message: string | null;
  // info 错误原因
  readonly cause: string | null;
  // info HTTP 状态码
  readonly statusCode?: number | null;
  // info 是否可重试
  readonly isRetryable?: boolean;
  // info 工具名称（工具执行错误时）
  readonly toolName?: string | null;
  // info 错误原因描述
  readonly reason?: string;
}

// info 可序列化的 AttachResult — Error 转为 SafeStreamError（脱敏后）
// info Electron IPC 无法保留 Error 原型链，且部分字段不可枚举，需显式序列化
// info F2: 移除诊断字段（stack/responseBody 等），仅保留业务字段，避免信息泄露
export type SerializableAttachResult =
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
  // info 流已出错，返回首个 execution 的错误（已脱敏）
  | { status: 'error'; error?: SafeStreamError };

// info 将内部 ExecutionSnapshot 转为可序列化版本（移除 abortSignal）
function toSerializableExecution(
  exec: ExecutionSnapshot,
): SerializableExecutionSnapshot {
  return {
    executionId: exec.executionId,
    status: exec.status,
    bufferedChunkCount: exec.bufferedChunkCount,
    droppedChunks: exec.droppedChunks,
    finalMessage: exec.finalMessage,
    awaitingApproval: exec.awaitingApproval,
  };
}

// info 将 TopicSnapshot 转为可序列化版本（移除 abortSignal）
function toSerializableTopic(
  snapshot: TopicSnapshot,
): SerializableTopicSnapshot {
  return {
    topicId: snapshot.topicId,
    status: snapshot.status,
    isMultiModel: snapshot.isMultiModel,
    listenerIds: snapshot.listenerIds,
    executions: snapshot.executions.map(toSerializableExecution),
  };
}

// info F2: 将 Error 转为脱敏的 SafeStreamError
// info 使用 serializeError 提取结构化字段，然后仅保留业务字段
function toSafeStreamError(error: Error): SafeStreamError {
  const serialized = serializeError(error);
  return {
    name: serialized.name,
    message: serialized.message,
    cause: serialized.cause,
    statusCode: serialized.statusCode,
    isRetryable: serialized.isRetryable,
    toolName: serialized.toolName,
    reason: serialized.reason,
  };
}

// info 将 AttachResult 转为可序列化版本（Error → SafeStreamError 脱敏）
function toSerializableAttachResult(
  result: AttachResult,
): SerializableAttachResult {
  switch (result.status) {
    case 'not-found':
      return { status: 'not-found' };
    case 'attached':
      return {
        status: 'attached',
        bufferedChunks: result.bufferedChunks,
        droppedChunks: result.droppedChunks,
      };
    case 'done':
      return { status: 'done', finalMessages: result.finalMessages };
    case 'paused':
      return { status: 'paused', finalMessages: result.finalMessages };
    case 'error':
      return {
        status: 'error',
        error: result.error ? toSafeStreamError(result.error) : undefined,
      };
  }
}

// info Edge AI 流诊断 — 返回指定 topic 的只读快照
// info 用途：开发调试 / 线上诊断 / 测试断言
// info 零侵入：仅读取状态，不修改流
// info 返回 null 表示 topic 不存在
export function handleEdgeStreamInspect(
  topicId: string,
): { data: { snapshot: SerializableTopicSnapshot | null } } {
  const streamManager = getStreamManager();
  const snapshot = streamManager.inspect(topicId);
  if (!snapshot) {
    aiLogger.info(
      `[edge/AI/streamInspect] topic 不存在: topicId=${topicId}`,
    );
    return { data: { snapshot: null } };
  }
  aiLogger.info(
    `[edge/AI/streamInspect] 诊断快照: topicId=${topicId}, status=${snapshot.status}, ` +
      `executions=${snapshot.executions.length}, listeners=${snapshot.listenerIds.length}`,
  );
  return { data: { snapshot: toSerializableTopic(snapshot) } };
}

// info Edge AI 流跨窗口重连 — 新窗口附加到活跃流并返回缓冲区快照
// info 用途：多窗口 / 窗口崩溃重开后恢复流状态
// info 区别于 streamOpen（创建新流）：attach 复用现有流，不重新发起模型调用
// info 终态流（done/paused/error）不附加 listener，仅返回终态数据
// info 活跃流附加 IpcWebContentsListener 并返回 bufferedChunks 供调用方重放
// info F1: 校验调用方 webContents.id 与流创建者一致，防止 IDOR
export function handleEdgeStreamAttach(
  topicId: string,
  mainWindowWebContents: Electron.WebContents,
): { data: { result: SerializableAttachResult } } {
  const streamManager = getStreamManager();

  // info F1: 归属校验 — 调用方 webContents.id 必须与流创建者一致
  // info 防止任意内网请求订阅其他窗口创建的流
  const creatorId = streamManager.getStreamCreator(topicId);
  const callerId = mainWindowWebContents.id;
  if (creatorId !== undefined && creatorId !== callerId) {
    aiLogger.warn(
      `[edge/AI/streamAttach] 归属校验失败: topicId=${topicId}, ` +
        `creatorId=${creatorId}, callerId=${callerId}`,
    );
    return { data: { result: { status: 'not-found' } } };
  }

  // info 创建 IPC 监听器（用于接收后续 chunk/done/error 事件）
  const ipcListener = new IpcWebContentsListener(mainWindowWebContents, topicId);

  // info 调用 StreamManager.attach — 内部根据流状态分支处理
  const rawResult = streamManager.attach(topicId, ipcListener);
  const result = toSerializableAttachResult(rawResult);

  aiLogger.info(
    `[edge/AI/streamAttach] 重连结果: topicId=${topicId}, status=${result.status}`,
  );

  return { data: { result } };
}
