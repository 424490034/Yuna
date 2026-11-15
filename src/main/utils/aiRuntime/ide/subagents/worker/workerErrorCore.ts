/**
 * workerErrorCore — 子代理 worker 错误元数据工具（纯逻辑层）
 *
 * 语义：
 * - 统一错误序列化 / 反序列化：跨线程保留 name/message/stack/statusCode/code/cause；
 * - 脱敏只改文本，不丢结构化字段，账户池 401/403/429 轮换分类可继续工作；
 * - 生命周期超时错误带稳定 code，调用方据此区分启动超时、排队超时与心跳卡死。
 */

import { redactCredentials } from '../../../core/credentialPatternsCore';

/** 错误载荷最大解析深度（防循环 cause 链） */
const WORKER_ERROR_MAX_DEPTH = 5;

/** 跨线程错误载荷（线程间无法传递 Error 实例语义，按结构重建） */
export interface WorkerRpcErrorPayload {
  /** 错误名 */
  name: string;
  /** 错误消息 */
  message: string;
  /** 错误堆栈（可缺失） */
  stack?: string;
  /** HTTP 状态码（账户轮换分类依据） */
  statusCode?: number;
  /** 兼容状态字段（部分 SDK 使用 status） */
  status?: number;
  /** 错误码（字符串或数字） */
  code?: string | number;
  /** 原因链（递归结构，深度受限） */
  cause?: WorkerRpcErrorPayload;
}

/** 远端错误重建选项（保留跨线程结构化元数据） */
export interface WorkerRpcRemoteErrorOptions {
  /** 原始堆栈 */
  stack?: string;
  /** HTTP 状态码 */
  statusCode?: number;
  /** 兼容状态字段 */
  status?: number;
  /** 错误码 */
  code?: string | number;
  /** 原因链（已重建为 Error） */
  cause?: unknown;
}

/** RPC 远端处理错误（由错误帧重建） */
export class WorkerRpcRemoteError extends Error {
  /** HTTP 状态码（供错误分类读取） */
  readonly statusCode?: number;

  /** 兼容状态字段 */
  readonly status?: number;

  /** 错误码 */
  readonly code?: string | number;

  /** 原因链 */
  override readonly cause?: unknown;

  constructor(message: string, name: string, options: WorkerRpcRemoteErrorOptions = {}) {
    super(message);
    this.name = name;
    if (options.stack) {
      this.stack = options.stack;
    }
    this.statusCode = options.statusCode;
    this.status = options.status;
    this.code = options.code;
    this.cause = options.cause;
  }
}

/** 读取对象的字符串字段（非字符串返回 undefined） */
function readStringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

/** 读取对象的数字字段（非数字返回 undefined） */
function readNumberField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 把任意错误序列化为可结构化克隆的载荷。
 * 递归保留 statusCode/status/code/cause，深度受限并用 WeakSet 防循环。
 */
export function serializeWorkerError(
  error: unknown,
  seen: WeakSet<object> = new WeakSet<object>(),
  depth = 0,
): WorkerRpcErrorPayload {
  if (depth >= WORKER_ERROR_MAX_DEPTH) {
    return { name: 'Error', message: '错误原因链过深，已截断' };
  }
  if (!error || typeof error !== 'object') {
    return { name: 'Error', message: String(error) };
  }
  if (seen.has(error)) {
    return { name: 'Error', message: '错误原因链存在循环引用' };
  }
  seen.add(error);
  const record = error as unknown as Record<string, unknown>;
  const message =
    error instanceof Error
      ? error.message
      : readStringField(record, 'message') ?? String(error);
  const payload: WorkerRpcErrorPayload = {
    name: error instanceof Error ? error.name || 'Error' : readStringField(record, 'name') ?? 'Error',
    message,
  };
  const stack = readStringField(record, 'stack');
  if (stack) {
    payload.stack = stack;
  }
  const statusCode = readNumberField(record, 'statusCode');
  if (statusCode !== undefined) {
    payload.statusCode = statusCode;
  }
  const status = readNumberField(record, 'status');
  if (status !== undefined) {
    payload.status = status;
  }
  const code = record.code;
  if (typeof code === 'string' || typeof code === 'number') {
    payload.code = code;
  }
  if (record.cause !== undefined && record.cause !== null) {
    payload.cause = serializeWorkerError(record.cause, seen, depth + 1);
  }
  return payload;
}

/** 由错误载荷重建 Error 实例，恢复跨线程结构化元数据与原因链 */
export function deserializeWorkerError(payload: WorkerRpcErrorPayload): WorkerRpcRemoteError {
  const cause =
    payload.cause !== undefined ? deserializeWorkerError(payload.cause) : undefined;
  return new WorkerRpcRemoteError(payload.message, payload.name || 'Error', {
    ...(payload.stack ? { stack: payload.stack } : {}),
    ...(payload.statusCode !== undefined ? { statusCode: payload.statusCode } : {}),
    ...(payload.status !== undefined ? { status: payload.status } : {}),
    ...(payload.code !== undefined ? { code: payload.code } : {}),
    ...(cause !== undefined ? { cause } : {}),
  });
}

/** 子代理 worker 生命周期错误码 */
export type SubagentWorkerErrorCode =
  | 'WORKER_READY_TIMEOUT'
  | 'WORKER_ACQUIRE_TIMEOUT'
  | 'WORKER_TURN_STALLED'
  | 'WORKER_TASK_DEGRADED';

/** 带稳定错误码的 worker 生命周期错误 */
export class SubagentWorkerError extends Error {
  /** 生命周期错误码 */
  readonly code: SubagentWorkerErrorCode;

  constructor(code: SubagentWorkerErrorCode, message: string) {
    super(message);
    this.name = 'SubagentWorkerError';
    this.code = code;
  }
}

/** 脱敏错误载荷文本（消息与堆栈），结构化字段原样保留 */
function redactErrorPayload(payload: WorkerRpcErrorPayload): WorkerRpcErrorPayload {
  return {
    ...payload,
    message: redactCredentials(payload.message).text,
    ...(payload.stack ? { stack: redactCredentials(payload.stack).text } : {}),
    ...(payload.cause ? { cause: redactErrorPayload(payload.cause) } : {}),
  };
}

/** 脱敏并保留结构化元数据的错误（返回 Error 实例，cause 链同样脱敏） */
export function sanitizeWorkerError(error: unknown): Error {
  return deserializeWorkerError(redactErrorPayload(serializeWorkerError(error)));
}

/** 判断错误是否属于中止语义（取消不应终止 worker） */
export function isAbortLikeWorkerError(error: unknown, depth = 0): boolean {
  if (depth > 3 || error === undefined || error === null) {
    return false;
  }
  if (error instanceof Error) {
    if (error.name === 'AbortError') {
      return true;
    }
    if (
      error.message.includes('aborted') ||
      error.message.includes('已中止') ||
      error.message.includes('已取消')
    ) {
      return true;
    }
    const cause = (error as { cause?: unknown }).cause;
    return cause !== undefined && isAbortLikeWorkerError(cause, depth + 1);
  }
  return String(error).includes('aborted');
}
