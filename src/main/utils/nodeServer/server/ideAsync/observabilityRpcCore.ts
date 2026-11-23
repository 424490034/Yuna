/**
 * 可观测性 RPC 核心 — 审批记录回放与用量账本范围统计的动作调度。
 * 依赖以接口注入，便于在无 Electron 环境下验证解析与响应形状。
 */

import type { SessionThreadMeta } from '../../../aiRuntime/ide/session/sessionStoreCore';
import {
  queryToolApprovalReplay,
  type ToolApprovalReplayEntry,
  type ToolApprovalReplayQuery,
  type ToolApprovalStatus,
} from '../../../aiRuntime/ide/session/toolApprovalRecordsCore';
import type { UsageJournalAggregate } from '../../../aiRuntime/ide/stats/usageJournalAggregate';

/** 可观测性动作标识 */
export type ObservabilityRpcAction = 'approvalReplay' | 'usageJournalRange';

/** 可观测性失败码 */
export type ObservabilityRpcCode =
  | 'invalid-request'
  | 'invalid-payload'
  | 'unknown-action'
  | 'session-unavailable'
  | 'usage-statistics-disabled'
  | 'usage-directory-missing'
  | 'domain-error';

/** 成功响应 */
export interface ObservabilityRpcSuccess<T> {
  /** 成功标记 */
  ok: true;
  /** 动作结果 */
  data: T;
}

/** 失败响应 */
export interface ObservabilityRpcFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: ObservabilityRpcCode;
  /** 可读失败说明 */
  error: string;
}

/** 统一响应 */
export type ObservabilityRpcResponse<T = unknown> =
  | ObservabilityRpcSuccess<T>
  | ObservabilityRpcFailure;

/** RPC 请求（宽松入参，调度层负责校验） */
export interface ObservabilityRpcRequest {
  /** 动作标识 */
  action?: unknown;
  /** 动作负载 */
  payload?: unknown;
}

/** 审批回放结果 */
export interface ApprovalReplayData {
  /** 按审批 id 合并后的回放条目 */
  entries: ToolApprovalReplayEntry[];
}

/** 用量账本范围结果 */
export interface UsageJournalRangeData {
  /** 范围起点（含） */
  fromMs: number;
  /** 范围终点（含） */
  toMs: number;
  /** 范围内聚合 */
  aggregate: UsageJournalAggregate;
}

/** 会话存储上下文（含线程 id） */
export interface ObservabilitySessionContext {
  /** 会话存储根 */
  root: string;
  /** 线程元数据 */
  meta: SessionThreadMeta;
  /** 线程 id */
  threadId: string;
}

/** 范围账本读取结果 */
export type ObservabilityUsageRangeRead =
  | { available: false; reason: 'disabled' | 'no-directory' }
  | { available: true; aggregate: UsageJournalAggregate };

/** 核心依赖 */
export interface ObservabilityRpcDeps {
  /** 按线程解析会话存储上下文 */
  resolveSession: (threadId: string) => ObservabilitySessionContext | null;
  /** 读取线程审批回放 */
  loadApprovalReplay: (
    context: ObservabilitySessionContext,
  ) => Promise<ToolApprovalReplayEntry[]>;
  /** 读取范围账本聚合 */
  readUsageJournalRange: (
    fromMs: number,
    toMs: number,
  ) => Promise<ObservabilityUsageRangeRead>;
}

/** 合法审批状态集合 */
const APPROVAL_STATUSES: readonly ToolApprovalStatus[] = [
  'pending',
  'approved',
  'denied',
  'cancelled',
  'timeout',
];

/** 负载校验错误（与运行期错误区分） */
class ObservabilityValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ObservabilityValidationError';
  }
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 构造失败响应 */
function failure(code: ObservabilityRpcCode, error: string): ObservabilityRpcFailure {
  return { ok: false, code, error };
}

/** 读取可选字符串（去空白，空串视为未提供） */
function readOptionalString(
  payload: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = payload[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new ObservabilityValidationError(`${key} must be a string`);
  }
  const trimmed = value.trim();
  return trimmed || undefined;
}

/** 判断是否为合法审批状态 */
function isApprovalStatus(value: unknown): value is ToolApprovalStatus {
  return typeof value === 'string' && APPROVAL_STATUSES.includes(value as ToolApprovalStatus);
}

/** 解析审批状态过滤（单值或数组） */
function readApprovalStatus(
  payload: Record<string, unknown>,
): ToolApprovalReplayQuery['status'] {
  const value = payload.status;
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    if (!isApprovalStatus(value)) {
      throw new ObservabilityValidationError('status is invalid');
    }
    return value;
  }
  if (!Array.isArray(value) || value.length === 0 || !value.every(isApprovalStatus)) {
    throw new ObservabilityValidationError('status must be a valid status or status array');
  }
  return value as ToolApprovalStatus[];
}

/** 解析可选布尔 */
function readOptionalBoolean(
  payload: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const value = payload[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new ObservabilityValidationError(`${key} must be a boolean`);
  }
  return value;
}

/** 解析必填字符串 */
function readRequiredString(
  payload: Record<string, unknown>,
  key: string,
): string {
  const value = readOptionalString(payload, key);
  if (!value) {
    throw new ObservabilityValidationError(`${key} is required`);
  }
  return value;
}

/** 执行审批记录回放 */
async function handleApprovalReplay(
  payload: Record<string, unknown>,
  deps: ObservabilityRpcDeps,
): Promise<ObservabilityRpcResponse<ApprovalReplayData>> {
  /** 线程 id */
  const threadId = readRequiredString(payload, 'threadId');
  /** 可选审批 id 过滤 */
  const approvalId = readOptionalString(payload, 'approvalId');
  /** 可选工具名过滤 */
  const toolName = readOptionalString(payload, 'toolName');
  /** 可选状态过滤 */
  const status = readApprovalStatus(payload);
  /** 可选陈旧记录过滤 */
  const staleOnly = readOptionalBoolean(payload, 'staleOnly');
  /** 过滤条件 */
  const query: ToolApprovalReplayQuery = {
    ...(approvalId ? { approvalId } : {}),
    ...(toolName ? { toolName } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(staleOnly !== undefined ? { staleOnly } : {}),
  };
  /** 会话上下文 */
  const context = deps.resolveSession(threadId);
  if (!context) {
    return failure('session-unavailable', 'session is unavailable');
  }
  /** 回放条目 */
  const entries = await deps.loadApprovalReplay(context);
  return { ok: true, data: { entries: queryToolApprovalReplay(entries, query) } };
}

/** 执行用量账本范围统计 */
async function handleUsageJournalRange(
  payload: Record<string, unknown>,
  deps: ObservabilityRpcDeps,
): Promise<ObservabilityRpcResponse<UsageJournalRangeData>> {
  /** 范围起点 */
  const fromMs = payload.fromMs;
  /** 范围终点 */
  const toMs = payload.toMs;
  if (
    typeof fromMs !== 'number'
    || typeof toMs !== 'number'
    || !Number.isFinite(fromMs)
    || !Number.isFinite(toMs)
    || fromMs > toMs
  ) {
    return failure('invalid-payload', 'fromMs and toMs must form a finite range');
  }
  /** 范围账本读取结果 */
  const result = await deps.readUsageJournalRange(fromMs, toMs);
  if (!result.available) {
    const code = result.reason === 'disabled'
      ? 'usage-statistics-disabled'
      : 'usage-directory-missing';
    return failure(code, `usage journal is unavailable: ${result.reason}`);
  }
  return { ok: true, data: { fromMs, toMs, aggregate: result.aggregate } };
}

/**
 * 调度可观测性 RPC 请求。
 * @param input 宽松请求
 * @param deps 核心依赖
 * @returns 结构化响应
 */
export async function dispatchObservabilityRpc(
  input: ObservabilityRpcRequest,
  deps: ObservabilityRpcDeps,
): Promise<ObservabilityRpcResponse> {
  /** 规范化动作标识 */
  const action = typeof input?.action === 'string' ? input.action.trim() : '';
  if (!action) {
    return failure('invalid-request', 'action is required');
  }
  /** 校验后的负载 */
  const rawPayload = input.payload;
  if (rawPayload !== undefined && rawPayload !== null && !isRecord(rawPayload)) {
    return failure('invalid-request', 'payload must be an object');
  }
  const payload = isRecord(rawPayload) ? rawPayload : {};
  try {
    if (action === 'approvalReplay') {
      return await handleApprovalReplay(payload, deps);
    }
    if (action === 'usageJournalRange') {
      return await handleUsageJournalRange(payload, deps);
    }
    return failure('unknown-action', `unknown action: ${action}`);
  } catch (error) {
    // info 校验失败归为 invalid-payload；依赖读取失败归为 domain-error
    if (error instanceof ObservabilityValidationError) {
      return failure('invalid-payload', error.message);
    }
    return failure('domain-error', error instanceof Error ? error.message : String(error));
  }
}
