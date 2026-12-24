/**
 * 可观测性面板客户端：审批回放与用量账本范围 RPC 的请求描述与结果映射。
 */

import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { request } from '../vendor/renderer/packages/ide/src/utils/request';
import type { UsageJournalAggregate } from '../vendor/main/utils/aiRuntime/ide/stats/usageJournalAggregate';

/** 审批回放状态 */
export type ToolApprovalReplayStatus =
  | 'pending'
  | 'approved'
  | 'denied'
  | 'cancelled'
  | 'timeout';

/** 审批回放条目 */
export interface ToolApprovalReplayEntry {
  /** 审批 id */
  approvalId: string;
  /** 工具名 */
  toolName: string;
  /** 回放状态 */
  status: ToolApprovalReplayStatus;
  /** 请求时间 */
  requestedAt: number | null;
  /** 解决时间 */
  resolvedAt: number | null;
  /** 失败原因 */
  reason?: string;
  /** 是否为孤立记录 */
  stale: boolean;
  /** 重复请求次数 */
  duplicateRequests: number;
  /** 重复解决次数 */
  duplicateResolutions: number;
}

/** 可观测性 RPC 动作 */
export type ObservabilityRpcAction = 'approvalReplay' | 'usageJournalRange';

/** 可观测性服务端失败码 */
export type ObservabilityRpcCode =
  | 'invalid-request'
  | 'invalid-payload'
  | 'unknown-action'
  | 'session-unavailable'
  | 'usage-statistics-disabled'
  | 'usage-directory-missing'
  | 'domain-error';

/** 可观测性服务端失败响应 */
export interface ObservabilityRpcFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: ObservabilityRpcCode;
  /** 可读失败说明 */
  error: string;
}

/** 可观测性 RPC 请求 */
export interface ObservabilityRpcRequest {
  /** 动作标识 */
  action?: unknown;
  /** 动作负载 */
  payload?: unknown;
}

/** 可观测性服务端成功响应 */
export interface ObservabilityRpcSuccess<T> {
  /** 成功标记 */
  ok: true;
  /** 动作结果 */
  data: T;
}

/** 可观测性 RPC 统一响应 */
export type ObservabilityRpcResponse<T = unknown> =
  | ObservabilityRpcSuccess<T>
  | ObservabilityRpcFailure;

/** 审批回放结果 */
export interface ApprovalReplayData {
  /** 合并后的审批回放条目 */
  entries: ToolApprovalReplayEntry[];
}

/** 用量账本范围结果 */
export interface UsageJournalRangeData {
  /** 范围起点（毫秒） */
  fromMs: number;
  /** 范围终点（毫秒） */
  toMs: number;
  /** 范围内聚合 */
  aggregate: UsageJournalAggregate;
}

/** 渲染端可观测失败码（含传输与响应形态异常） */
export type ObservabilityClientErrorCode = ObservabilityRpcCode | 'transport-error' | 'invalid-response';

/** 渲染端请求入参 */
export interface ObservabilityRequestInput {
  /** 动作标识 */
  action: ObservabilityRpcAction;
  /** 动作负载 */
  payload?: Record<string, unknown>;
}

/** 渲染端成功结果 */
export interface ObservabilitySuccessResult<T> {
  /** 成功标记 */
  ok: true;
  /** 动作结果 */
  data: T;
}

/** 渲染端失败结果 */
export interface ObservabilityFailureResult {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: ObservabilityClientErrorCode;
  /** 可读失败说明 */
  error: string;
}

/** 渲染端统一结果 */
export type ObservabilityResult<T = unknown> =
  | ObservabilitySuccessResult<T>
  | ObservabilityFailureResult;

/** 渲染端请求描述 */
export interface ObservabilityRequestDescriptor {
  /** 统一 RPC 路径 */
  url: NodeIPCServerUrl;
  /** 固定 POST 方法 */
  method: 'post';
  /** 请求体 */
  data: ObservabilityRpcRequest;
}

/** 服务端支持的全部失败码 */
const OBSERVABILITY_ERROR_CODES: readonly ObservabilityRpcCode[] = [
  'invalid-request',
  'invalid-payload',
  'unknown-action',
  'session-unavailable',
  'usage-statistics-disabled',
  'usage-directory-missing',
  'domain-error',
];

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断是否为服务端稳定失败码 */
function isErrorCode(value: unknown): value is ObservabilityRpcCode {
  return typeof value === 'string' && OBSERVABILITY_ERROR_CODES.includes(value as ObservabilityRpcCode);
}

/** 判断是否为服务端结构化失败 */
function isObservabilityFailure(value: unknown): value is ObservabilityRpcFailure {
  return (
    isRecord(value) &&
    value.ok === false &&
    isErrorCode(value.code) &&
    typeof value.error === 'string'
  );
}

/** 构造渲染端失败结果 */
function failure(code: ObservabilityClientErrorCode, error: string): ObservabilityFailureResult {
  return { ok: false, code, error };
}

/** 构造请求体 */
export function createObservabilityBody(input: ObservabilityRequestInput): ObservabilityRpcRequest {
  return { action: input.action, payload: input.payload };
}

/** 构造统一 RPC 请求描述 */
export function createObservabilityRequest(
  input: ObservabilityRequestInput,
): ObservabilityRequestDescriptor {
  return {
    url: NodeIPCServerUrl.IdeObservabilityRpc,
    method: 'post',
    data: createObservabilityBody(input),
  };
}

/** 将服务端响应映射为可辨识结果（畸形响应不抛出） */
export function mapObservabilityResponse<T = unknown>(
  response: ObservabilityRpcResponse,
): ObservabilityResult<T> {
  if (isRecord(response) && response.ok === true) {
    return { ok: true, data: response.data as T };
  }
  if (isObservabilityFailure(response)) {
    return { ok: false, code: response.code, error: response.error };
  }
  return failure('invalid-response', 'observability response is invalid');
}

/** 将任意异常归一化为可辨识失败结果 */
export function toObservabilityFailure(error: unknown): ObservabilityFailureResult {
  /** 异常中携带的服务端响应体 */
  const responseData =
    isRecord(error) && isRecord(error.response) ? error.response.data : undefined;
  if (isObservabilityFailure(responseData)) {
    return failure(responseData.code, responseData.error);
  }
  if (error instanceof Error) {
    return failure('transport-error', error.message || 'observability request failed');
  }
  if (typeof error === 'string' && error) {
    return failure('transport-error', error);
  }
  return failure('transport-error', 'observability request failed');
}

/** 执行统一 RPC 请求并返回可辨识结果（不抛出传输异常） */
export async function observabilityRequest<T = unknown>(
  input: ObservabilityRequestInput,
): Promise<ObservabilityResult<T>> {
  try {
    /** 统一路径与 POST 请求 */
    const response = await request<ObservabilityRpcResponse>(createObservabilityRequest(input));
    return mapObservabilityResponse<T>(response.data);
  } catch (error) {
    return toObservabilityFailure(error);
  }
}
