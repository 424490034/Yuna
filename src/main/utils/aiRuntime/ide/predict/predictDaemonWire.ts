/**
 * 本地预测 daemon 线路层：端点解析、请求/响应校验与按行分帧。
 */

import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import type {
  PredictDaemonEndpointOptions,
  PredictDaemonRequest,
  PredictDaemonRequestId,
  PredictDaemonResponse,
} from './predictDaemonProtocol';
import type { PredictFailureReason } from './predictTypes';

/** Windows 命名管道前缀 */
const WINDOWS_PIPE_PREFIX = '\\\\.\\pipe\\';

/** 合法失败原因集合 */
const FAILURE_REASONS: ReadonlySet<string> = new Set<PredictFailureReason>([
  'disabled',
  'invalid-method',
  'timeout',
  'context-exceeded',
  'engine-unavailable',
  'engine-error',
]);

/**
 * 解析本机 daemon 端点：Windows 使用命名管道，其它平台使用 Unix 套接字。
 * @param options 端点选项
 * @returns 端点路径
 */
export function resolvePredictDaemonEndpoint(options: PredictDaemonEndpointOptions = {}): string {
  /** 运行平台 */
  const platform = options.platform ?? process.platform;
  /** 端点后缀 */
  const suffix = options.suffix ?? randomUUID();
  if (platform === 'win32') {
    return `${WINDOWS_PIPE_PREFIX}yuna-predict-${suffix}`;
  }
  return path.join(os.tmpdir(), `yuna-predict-${suffix}.sock`);
}

/**
 * 判断端点是否为 Windows 命名管道。
 * @param endpoint 端点路径
 * @returns 是否为命名管道
 */
export function isPredictNamedPipe(endpoint: string): boolean {
  return endpoint.startsWith(WINDOWS_PIPE_PREFIX);
}

/**
 * 判断值是否为普通对象。
 * @param value 原始值
 * @returns 是否为普通对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 解析请求标识。
 * @param value 原始值
 * @returns 合法标识或 null
 */
function parseRequestId(value: unknown): PredictDaemonRequestId | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
}

/**
 * 解析字符串数组。
 * @param value 原始值
 * @returns 合法数组或 null
 */
function parseTextArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  /** 文本数组 */
  const texts: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      return null;
    }
    texts.push(item);
  }
  return texts;
}

/** 请求解析结果 */
export type PredictDaemonParseResult =
  | { ok: true; request: PredictDaemonRequest }
  | { ok: false; id: PredictDaemonRequestId | null; error: string };

/**
 * 校验并解析一行请求。
 * @param line 原始行
 * @returns 解析结果
 */
export function parsePredictDaemonRequest(line: string): PredictDaemonParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return { ok: false, id: null, error: 'malformed request: invalid JSON' };
  }
  if (!isRecord(raw)) {
    return { ok: false, id: null, error: 'malformed request: expected object' };
  }
  /** 请求标识 */
  const id = parseRequestId(raw.id);
  if (id === null) {
    return { ok: false, id: null, error: 'malformed request: invalid id' };
  }
  if (raw.op === 'ping') {
    return { ok: true, request: { id, op: 'ping' } };
  }
  if (raw.op === 'complete') {
    if (typeof raw.before !== 'string' || typeof raw.prefix !== 'string') {
      return { ok: false, id, error: 'malformed request: invalid complete fields' };
    }
    return { ok: true, request: { id, op: 'complete', before: raw.before, prefix: raw.prefix } };
  }
  if (raw.op === 'feedback') {
    if (
      typeof raw.before !== 'string' ||
      typeof raw.suggestion !== 'string' ||
      typeof raw.accepted !== 'boolean'
    ) {
      return { ok: false, id, error: 'malformed request: invalid feedback fields' };
    }
    return {
      ok: true,
      request: {
        id,
        op: 'feedback',
        before: raw.before,
        suggestion: raw.suggestion,
        accepted: raw.accepted,
      },
    };
  }
  if (raw.op === 'sync') {
    if (raw.texts === undefined) {
      return { ok: true, request: { id, op: 'sync' } };
    }
    /** 文本数组 */
    const texts = parseTextArray(raw.texts);
    if (!texts) {
      return { ok: false, id, error: 'malformed request: invalid sync texts' };
    }
    return { ok: true, request: { id, op: 'sync', texts } };
  }
  return { ok: false, id, error: 'malformed request: unknown op' };
}

/**
 * 判断值是否为合法失败原因。
 * @param value 原始值
 * @returns 是否为失败原因
 */
function isFailureReason(value: unknown): value is PredictFailureReason {
  return typeof value === 'string' && FAILURE_REASONS.has(value);
}

/**
 * 校验并解析一行响应。
 * @param line 原始行
 * @returns 响应或 null
 */
export function parsePredictDaemonResponse(line: string): PredictDaemonResponse | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(raw) || typeof raw.id !== 'number' || typeof raw.ok !== 'boolean') {
    return null;
  }
  if (!raw.ok) {
    if (typeof raw.error !== 'string') {
      return null;
    }
    if (isFailureReason(raw.reason)) {
      return { id: raw.id, ok: false, error: raw.error, reason: raw.reason };
    }
    return { id: raw.id, ok: false, error: raw.error };
  }
  if (typeof raw.op !== 'string') {
    return null;
  }
  // 已校验基础字段，按协议形状交给调用方
  return raw as unknown as PredictDaemonResponse;
}

/**
 * 从缓冲区提取完整行，保留未完成尾部。
 * @param buffer 累积缓冲
 * @returns 完整行字节与剩余缓冲
 */
export function extractPredictLines(buffer: Buffer): { lines: Buffer[]; rest: Buffer } {
  /** 完整行 */
  const lines: Buffer[] = [];
  /** 行起始位置 */
  let start = 0;
  for (;;) {
    /** 换行位置 */
    const index = buffer.indexOf(0x0a, start);
    if (index < 0) {
      break;
    }
    lines.push(buffer.subarray(start, index));
    start = index + 1;
  }
  return { lines, rest: buffer.subarray(start) };
}
