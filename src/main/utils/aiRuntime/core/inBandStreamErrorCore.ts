/**
 * inBandStreamErrorCore — HTTP 200 流内错误帧归一化构造。
 *
 * 部分网关在正常流里下发 {"error":...} / {code,message,status,details} 等
 * 错误载荷，而不是非 2xx 响应。本文件把各类形态统一成携带状态码、错误码、
 * RPC details 与原始响应头的 Error，让下游重试裁决、凭据轮换与文案生成
 * 共用同一入口，而不是按帧形态各写一套分支。
 */

import type { ProviderStopDetails } from './providerStopDetailsCore';

/** 流内错误帧构造选项 */
export interface InBandErrorOptions {
  // info 原始响应头（x-should-retry / retry-after-* 随错误对象传递）
  headers?: Headers;
}

/** 未知值安全收窄为普通对象 */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

// info 从对象读取非空字符串字段
function readString(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

// info 从对象读取数组字段（仅接受非空数组）
function readArray(record: Record<string, unknown> | undefined, key: string): unknown[] | undefined {
  const value = record?.[key];
  return Array.isArray(value) && value.length > 0 ? value : undefined;
}

/** 从 100-599 数字或三位数字串读取状态码（不从文案杜撰） */
export function readInBandStatus(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) {
    return value;
  }
  if (typeof value === 'string' && /^\d{3}$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return parsed >= 100 && parsed <= 599 ? parsed : undefined;
  }
  return undefined;
}

// info 从载荷提取用于展示的消息文本（缺失时保留 JSON 摘要，避免空文案）
function readPayloadMessage(payload: unknown, record: Record<string, unknown> | undefined): string {
  if (typeof payload === 'string' && payload.trim()) {
    return payload;
  }
  const message = readString(record, 'message');
  if (message) {
    return message;
  }
  return JSON.stringify(payload ?? null).substring(0, 200);
}

/**
 * 构造流内错误帧错误对象：
 * - 拆分嵌套 error 载荷（OpenAI/Google/Anthropic 错误壳）；
 * - 状态码同时写入 statusCode / status，供既有分类链路识别；
 * - 保留 errorCode / errorStatus / rpcDetails，供结构化限流细分读取；
 * - 响应头随错误对象传递，供 x-should-retry 与 Retry-After 统一裁决。
 */
export function buildInBandStreamError(payload: unknown, options?: InBandErrorOptions): Error {
  const record = asRecord(payload);
  // info 嵌套错误壳优先取内层字段，缺失时回落外层
  const inner = asRecord(record?.error) ?? record;
  const error = new Error(readPayloadMessage(record?.error ?? payload, inner ?? record));
  const carrier = error as unknown as Record<string, unknown>;

  const status = readInBandStatus(inner?.status) ?? readInBandStatus(inner?.code);
  if (status !== undefined) {
    // info 与既有非 2xx 错误 part 同形态：状态码随错误对象携带供下游分类识别
    carrier.statusCode = status;
    carrier.status = status;
  }

  const rawCode = inner?.code ?? record?.code;
  const errorCode =
    readString(inner, 'code') ??
    readString(inner, 'type') ??
    readString(record, 'code') ??
    (typeof rawCode === 'number' ? String(rawCode) : undefined);
  if (errorCode) {
    carrier.errorCode = errorCode;
  }
  const errorStatus = readString(inner, 'status');
  if (errorStatus && !/^\d+$/.test(errorStatus)) {
    carrier.errorStatus = errorStatus;
  }
  const details = readArray(inner, 'details') ?? readArray(record, 'details');
  if (details) {
    carrier.rpcDetails = details;
  }
  if (options?.headers) {
    carrier.headers = options.headers;
  }
  return error;
}

/** 流错误事件携带的结构化字段（供重试门重建统一分类错误） */
export interface StreamErrorEventFields {
  // info 展示消息
  message: string;
  // info HTTP 状态码
  statusCode?: number;
  // info provider 原始错误码（如 insufficient_quota）
  errorCode?: string;
  // info Google RPC 状态名（如 RESOURCE_EXHAUSTED）
  errorStatus?: string;
  // info Google RPC 详情数组（结构化配额细分）
  rpcDetails?: unknown[];
  // info 上游响应头（x-should-retry / retry-after-*）
  headers?: Headers;
  // info provider 结束明细（拒答分类/解释；回合重试层据此编排恢复）
  stopDetails?: ProviderStopDetails;
}

/**
 * 由流错误事件字段重建错误对象：
 * 保留状态码、错误码、RPC 状态/详情与响应头，供 describeStreamError 与重试裁决统一消费。
 */
export function rebuildErrorFromStreamEvent(fields: StreamErrorEventFields): Error {
  const error = new Error(fields.message);
  const carrier = error as unknown as Record<string, unknown>;
  if (fields.statusCode !== undefined) {
    // info 同时写入 status/statusCode，兼容两套既有的状态码读取口径
    carrier.statusCode = fields.statusCode;
    carrier.status = fields.statusCode;
  }
  if (fields.errorCode) {
    carrier.errorCode = fields.errorCode;
  }
  if (fields.errorStatus) {
    carrier.errorStatus = fields.errorStatus;
  }
  if (fields.rpcDetails) {
    carrier.rpcDetails = fields.rpcDetails;
  }
  if (fields.headers) {
    carrier.headers = fields.headers;
  }
  if (fields.stopDetails) {
    carrier.stopDetails = fields.stopDetails;
  }
  return error;
}

/**
 * 把错误对象上挂载的结构化细节重建成 Google RPC 错误信封文本。
 * 结构化细分核心按 JSON 文本解析，拼在消息后参与分类而不影响界面展示。
 */
export function buildRpcEnvelopeText(error: unknown): string | undefined {
  const record = asRecord(error);
  if (!record) {
    return undefined;
  }
  const details = Array.isArray(record.rpcDetails) ? record.rpcDetails : undefined;
  const status = typeof record.errorStatus === 'string' ? record.errorStatus : undefined;
  const code = typeof record.errorCode === 'string' ? record.errorCode : undefined;
  if (!details && !status) {
    return undefined;
  }
  return JSON.stringify({ error: { ...(status ? { status } : {}), ...(code ? { code } : {}), details } });
}
