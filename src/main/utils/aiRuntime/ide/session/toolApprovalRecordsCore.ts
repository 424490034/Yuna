// info 审批记录纯核：请求/结算载荷、会话 entry 解析、回放与查询，无 IO

import type { SessionEntry } from './sessionEntriesCore';

/** 审批请求自定义 entry 类型 */
export const TOOL_APPROVAL_REQUESTED_TYPE = 'tool_approval_requested';

/** 审批结算自定义 entry 类型 */
export const TOOL_APPROVAL_RESOLVED_TYPE = 'tool_approval_resolved';

/** 审批记录载荷版本 */
export const TOOL_APPROVAL_RECORDS_VERSION = 1;

/** 审批终态：通过/拒绝/取消/超时 */
export type ToolApprovalOutcome = 'approved' | 'denied' | 'cancelled' | 'timeout';

/** 回放状态：未结算保持 pending */
export type ToolApprovalStatus = 'pending' | ToolApprovalOutcome;

/** 请求记录写入入参 */
export interface ToolApprovalRequestedInput {
  /** 审批 id（与运行时审批卡一致） */
  approvalId: string;
  /** 会话线程 id */
  threadId: string;
  /** 工具名 */
  toolName: string;
  /** shell 命令正文 */
  command?: string;
  /** 写入目标路径 */
  path?: string;
  /** 可读动作摘要 */
  detail?: string;
  /** 子任务标识 */
  agentId?: string;
  /** 请求时刻（毫秒） */
  requestedAt: number;
}

/** 结算记录写入入参 */
export interface ToolApprovalResolvedInput {
  /** 审批 id */
  approvalId: string;
  /** 会话线程 id */
  threadId: string;
  /** 工具名 */
  toolName: string;
  /** 是否通过 */
  approved: boolean;
  /** 终态分类 */
  outcome: ToolApprovalOutcome;
  /** 拒绝/取消原因 */
  reason?: string;
  /** 结算时刻（毫秒） */
  resolvedAt: number;
}

/** 请求载荷（custom entry.data） */
export interface ToolApprovalRequestedPayload extends ToolApprovalRequestedInput {
  /** 载荷类型 */
  type: typeof TOOL_APPROVAL_REQUESTED_TYPE;
  /** 载荷版本 */
  version: typeof TOOL_APPROVAL_RECORDS_VERSION;
}

/** 结算载荷（custom entry.data） */
export interface ToolApprovalResolvedPayload extends ToolApprovalResolvedInput {
  /** 载荷类型 */
  type: typeof TOOL_APPROVAL_RESOLVED_TYPE;
  /** 载荷版本 */
  version: typeof TOOL_APPROVAL_RECORDS_VERSION;
}

/** 解析后的请求记录 */
export interface ToolApprovalRequestedRecord extends ToolApprovalRequestedInput {
  /** 记录类别 */
  kind: 'requested';
  /** 来源 entry id */
  entryId: string;
}

/** 解析后的结算记录 */
export interface ToolApprovalResolvedRecord extends ToolApprovalResolvedInput {
  /** 记录类别 */
  kind: 'resolved';
  /** 来源 entry id */
  entryId: string;
}

/** 解析后的审批记录 */
export type ToolApprovalRecord = ToolApprovalRequestedRecord | ToolApprovalResolvedRecord;

/** 单个审批 id 的回放结果 */
export interface ToolApprovalReplayEntry {
  /** 审批 id */
  approvalId: string;
  /** 会话线程 id */
  threadId: string;
  /** 工具名 */
  toolName: string;
  /** shell 命令正文 */
  command?: string;
  /** 写入目标路径 */
  path?: string;
  /** 可读动作摘要 */
  detail?: string;
  /** 子任务标识 */
  agentId?: string;
  /** 请求时刻（缺失表示只有迟到结算） */
  requestedAt: number | null;
  /** 结算时刻（未结算为 null） */
  resolvedAt: number | null;
  /** 是否通过（未结算为 null） */
  approved: boolean | null;
  /** 当前状态 */
  status: ToolApprovalStatus;
  /** 拒绝/取消原因 */
  reason?: string;
  /** 重复请求计数 */
  duplicateRequests: number;
  /** 重复结算计数 */
  duplicateResolutions: number;
  /** 无请求或乱序结算的陈旧标记 */
  stale: boolean;
}

/** 回放查询条件 */
export interface ToolApprovalReplayQuery {
  /** 审批 id 精确匹配 */
  approvalId?: string;
  /** 线程 id 精确匹配 */
  threadId?: string;
  /** 工具名精确匹配 */
  toolName?: string;
  /** 状态匹配（单值或多值） */
  status?: ToolApprovalStatus | readonly ToolApprovalStatus[];
  /** 仅返回陈旧记录 */
  staleOnly?: boolean;
}

/** 合法终态集合 */
const OUTCOMES = new Set<ToolApprovalOutcome>(['approved', 'denied', 'cancelled', 'timeout']);

/** 判断普通对象 */
function isRecordLike(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 判断合法终态 */
function isOutcome(value: unknown): value is ToolApprovalOutcome {
  return typeof value === 'string' && OUTCOMES.has(value as ToolApprovalOutcome);
}

/** 判断合法时间戳 */
function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 可选字符串字段判定 */
function optionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

/** 构造请求载荷 */
export function buildToolApprovalRequestedPayload(
  input: ToolApprovalRequestedInput,
): ToolApprovalRequestedPayload {
  return {
    type: TOOL_APPROVAL_REQUESTED_TYPE,
    version: TOOL_APPROVAL_RECORDS_VERSION,
    approvalId: input.approvalId,
    threadId: input.threadId,
    toolName: input.toolName,
    ...(input.command !== undefined ? { command: input.command } : {}),
    ...(input.path !== undefined ? { path: input.path } : {}),
    ...(input.detail !== undefined ? { detail: input.detail } : {}),
    ...(input.agentId !== undefined ? { agentId: input.agentId } : {}),
    requestedAt: input.requestedAt,
  };
}

/** 构造结算载荷 */
export function buildToolApprovalResolvedPayload(
  input: ToolApprovalResolvedInput,
): ToolApprovalResolvedPayload {
  return {
    type: TOOL_APPROVAL_RESOLVED_TYPE,
    version: TOOL_APPROVAL_RECORDS_VERSION,
    approvalId: input.approvalId,
    threadId: input.threadId,
    toolName: input.toolName,
    approved: input.approved,
    outcome: input.outcome,
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
    resolvedAt: input.resolvedAt,
  };
}

/** 解析请求记录（非法返回 null） */
function parseRequestedRecord(
  entry: SessionEntry,
  data: Record<string, unknown>,
): ToolApprovalRequestedRecord | null {
  const { approvalId, threadId, toolName, requestedAt } = data;
  if (
    typeof approvalId !== 'string'
    || !approvalId
    || typeof threadId !== 'string'
    || !threadId
    || typeof toolName !== 'string'
    || !toolName
    || !isTimestamp(requestedAt)
    || !optionalString(data.command)
    || !optionalString(data.path)
    || !optionalString(data.detail)
    || !optionalString(data.agentId)
  ) {
    return null;
  }
  return {
    kind: 'requested',
    entryId: entry.id,
    approvalId,
    threadId,
    toolName,
    ...(typeof data.command === 'string' ? { command: data.command } : {}),
    ...(typeof data.path === 'string' ? { path: data.path } : {}),
    ...(typeof data.detail === 'string' ? { detail: data.detail } : {}),
    ...(typeof data.agentId === 'string' ? { agentId: data.agentId } : {}),
    requestedAt,
  };
}

/** 解析结算记录（非法返回 null） */
function parseResolvedRecord(
  entry: SessionEntry,
  data: Record<string, unknown>,
): ToolApprovalResolvedRecord | null {
  const { approvalId, threadId, toolName, approved, outcome, resolvedAt } = data;
  if (
    typeof approvalId !== 'string'
    || !approvalId
    || typeof threadId !== 'string'
    || !threadId
    || typeof toolName !== 'string'
    || !toolName
    || typeof approved !== 'boolean'
    || !isOutcome(outcome)
    || !isTimestamp(resolvedAt)
    || !optionalString(data.reason)
  ) {
    return null;
  }
  return {
    kind: 'resolved',
    entryId: entry.id,
    approvalId,
    threadId,
    toolName,
    approved,
    outcome,
    ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
    resolvedAt,
  };
}

/**
 * 从会话 entry 序列解析审批记录（时间正序；非法载荷静默忽略）。
 * @param entries 会话 entry 序列
 * @returns 审批请求与结算记录
 */
export function readToolApprovalRecords(
  entries: readonly SessionEntry[],
): ToolApprovalRecord[] {
  const records: ToolApprovalRecord[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'custom' || !isRecordLike(entry.data)) {
      continue;
    }
    const data = entry.data;
    if (data.type === TOOL_APPROVAL_REQUESTED_TYPE) {
      const record = parseRequestedRecord(entry, data);
      if (record) {
        records.push(record);
      }
      continue;
    }
    if (data.type === TOOL_APPROVAL_RESOLVED_TYPE) {
      const record = parseResolvedRecord(entry, data);
      if (record) {
        records.push(record);
      }
    }
  }
  return records;
}

/**
 * 回放审批记录：按审批 id 合并请求与首次结算。
 * 重复请求/重复结算只计数不覆盖；无请求的迟到结算标记 stale。
 * @param records 解析后的审批记录
 * @returns 按首次出现顺序排列的回放结果
 */
export function replayToolApprovalRecords(
  records: readonly ToolApprovalRecord[],
): ToolApprovalReplayEntry[] {
  const byId = new Map<string, ToolApprovalReplayEntry>();
  for (const record of records) {
    const existing = byId.get(record.approvalId);
    if (record.kind === 'requested') {
      if (existing) {
        existing.duplicateRequests += 1;
        continue;
      }
      byId.set(record.approvalId, {
        approvalId: record.approvalId,
        threadId: record.threadId,
        toolName: record.toolName,
        ...(record.command !== undefined ? { command: record.command } : {}),
        ...(record.path !== undefined ? { path: record.path } : {}),
        ...(record.detail !== undefined ? { detail: record.detail } : {}),
        ...(record.agentId !== undefined ? { agentId: record.agentId } : {}),
        requestedAt: record.requestedAt,
        resolvedAt: null,
        approved: null,
        status: 'pending',
        duplicateRequests: 0,
        duplicateResolutions: 0,
        stale: false,
      });
      continue;
    }
    if (existing) {
      // info 只认首次结算：晚到/重复审批不改变终态
      if (existing.resolvedAt !== null) {
        existing.duplicateResolutions += 1;
        continue;
      }
      existing.resolvedAt = record.resolvedAt;
      existing.approved = record.approved;
      existing.status = record.outcome;
      if (record.reason !== undefined) {
        existing.reason = record.reason;
      }
      continue;
    }
    byId.set(record.approvalId, {
      approvalId: record.approvalId,
      threadId: record.threadId,
      toolName: record.toolName,
      requestedAt: null,
      resolvedAt: record.resolvedAt,
      approved: record.approved,
      status: record.outcome,
      ...(record.reason !== undefined ? { reason: record.reason } : {}),
      duplicateRequests: 0,
      duplicateResolutions: 0,
      stale: true,
    });
  }
  return [...byId.values()];
}

/**
 * 按条件查询回放结果（纯过滤，不修改入参）。
 * @param replay 回放结果
 * @param query 查询条件
 * @returns 命中的回放条目
 */
export function queryToolApprovalReplay(
  replay: readonly ToolApprovalReplayEntry[],
  query: ToolApprovalReplayQuery = {},
): ToolApprovalReplayEntry[] {
  const statuses =
    query.status === undefined
      ? undefined
      : typeof query.status === 'string'
        ? new Set<ToolApprovalStatus>([query.status])
        : new Set<ToolApprovalStatus>(query.status);
  return replay.filter((item) => {
    if (query.approvalId !== undefined && item.approvalId !== query.approvalId) {
      return false;
    }
    if (query.threadId !== undefined && item.threadId !== query.threadId) {
      return false;
    }
    if (query.toolName !== undefined && item.toolName !== query.toolName) {
      return false;
    }
    if (statuses !== undefined && !statuses.has(item.status)) {
      return false;
    }
    if (query.staleOnly === true && !item.stale) {
      return false;
    }
    return true;
  });
}
