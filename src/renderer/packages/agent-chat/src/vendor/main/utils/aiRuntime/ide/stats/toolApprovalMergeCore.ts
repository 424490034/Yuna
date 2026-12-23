/**
 * toolApprovalMergeCore — 工具审批记录的规范化与跨增量合并（纯函数）
 *
 * 口径：
 * - 审批请求与结果可能落在不同增量同步批次，按 (sessionFile, toolCallId) 合并；
 * - 后到的非空字段覆盖旧值，未携带的字段保留旧值；
 * - approved=false 是有效值，必须覆盖旧值而不是被当作空值跳过。
 */

/** 工具审批记录 */
export interface ToolApprovalRecord {
  /** 工具调用 id */
  toolCallId: string;
  /** 会话文件路径 */
  sessionFile: string;
  /** 会话所在目录 */
  folder: string;
  /** 工具名 */
  toolName: string;
  /** 父工具调用 id（子代理场景） */
  parentToolCallId?: string;
  /** 审批模式 */
  approvalMode?: string;
  /** 请求审批时刻 */
  requestedAt?: number;
  /** 请求原因 */
  requestReason?: string;
  /** 是否通过（false 为有效决议） */
  approved?: boolean;
  /** 决议时刻 */
  resolvedAt?: number;
  /** 决议原因 */
  resolveReason?: string;
}

/** 读取可选文本（去首尾空白，空串返回 undefined） */
function readText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** 读取可选非负时间戳（非法返回 undefined） */
function readTimestamp(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return value;
}

/** 读取可选布尔 */
function readBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * 规范化单条审批记录
 *
 * @param value 外部读取的未知值
 * @returns 有效记录；缺 toolCallId 或 sessionFile 返回 null
 */
export function normalizeToolApprovalRecord(value: unknown): ToolApprovalRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const toolCallId = readText(raw.toolCallId);
  const sessionFile = readText(raw.sessionFile);
  if (!toolCallId || !sessionFile) {
    return null;
  }
  const record: ToolApprovalRecord = {
    toolCallId,
    sessionFile,
    folder: readText(raw.folder) ?? '',
    toolName: readText(raw.toolName) ?? 'unknown',
  };
  const parentToolCallId = readText(raw.parentToolCallId);
  if (parentToolCallId) record.parentToolCallId = parentToolCallId;
  const approvalMode = readText(raw.approvalMode);
  if (approvalMode) record.approvalMode = approvalMode;
  const requestedAt = readTimestamp(raw.requestedAt);
  if (requestedAt !== undefined) record.requestedAt = requestedAt;
  const requestReason = readText(raw.requestReason);
  if (requestReason) record.requestReason = requestReason;
  const approved = readBoolean(raw.approved);
  if (approved !== undefined) record.approved = approved;
  const resolvedAt = readTimestamp(raw.resolvedAt);
  if (resolvedAt !== undefined) record.resolvedAt = resolvedAt;
  const resolveReason = readText(raw.resolveReason);
  if (resolveReason) record.resolveReason = resolveReason;
  return record;
}

/**
 * 规范化审批记录数组（丢弃非法项并按主键去重合并）
 *
 * @param value 外部读取的未知值
 * @returns 有效记录数组（无非空项返回空数组）
 */
export function normalizeToolApprovalRecords(value: unknown): ToolApprovalRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const records: ToolApprovalRecord[] = [];
  for (const item of value) {
    const record = normalizeToolApprovalRecord(item);
    if (record) {
      records.push(record);
    }
  }
  return mergeToolApprovalRecords([], records);
}

/** 审批记录主键 */
function approvalKeyOf(record: ToolApprovalRecord): string {
  return `${record.sessionFile}\u0000${record.toolCallId}`;
}

/**
 * 合并两条同主键审批记录（后到非空覆盖）
 *
 * @param previous 先到记录
 * @param next 后到记录
 * @returns 合并结果
 */
export function mergeToolApprovalRecordPair(
  previous: ToolApprovalRecord,
  next: ToolApprovalRecord,
): ToolApprovalRecord {
  const merged: ToolApprovalRecord = {
    toolCallId: next.toolCallId,
    sessionFile: next.sessionFile,
    folder: next.folder || previous.folder,
    toolName: next.toolName === 'unknown' ? previous.toolName : next.toolName,
  };
  const parentToolCallId = next.parentToolCallId ?? previous.parentToolCallId;
  if (parentToolCallId) merged.parentToolCallId = parentToolCallId;
  const approvalMode = next.approvalMode ?? previous.approvalMode;
  if (approvalMode) merged.approvalMode = approvalMode;
  const requestedAt = next.requestedAt ?? previous.requestedAt;
  if (requestedAt !== undefined) merged.requestedAt = requestedAt;
  const requestReason = next.requestReason ?? previous.requestReason;
  if (requestReason) merged.requestReason = requestReason;
  const approved = next.approved ?? previous.approved;
  if (approved !== undefined) merged.approved = approved;
  const resolvedAt = next.resolvedAt ?? previous.resolvedAt;
  if (resolvedAt !== undefined) merged.resolvedAt = resolvedAt;
  const resolveReason = next.resolveReason ?? previous.resolveReason;
  if (resolveReason) merged.resolveReason = resolveReason;
  return merged;
}

/**
 * 合并两批审批记录（跨增量同步，保持先到顺序）
 *
 * @param existing 已有记录
 * @param incoming 新到记录
 * @returns 按主键合并后的记录
 */
export function mergeToolApprovalRecords(
  existing: readonly ToolApprovalRecord[],
  incoming: readonly ToolApprovalRecord[],
): ToolApprovalRecord[] {
  const merged = new Map<string, ToolApprovalRecord>();
  for (const record of existing) {
    merged.set(approvalKeyOf(record), record);
  }
  for (const record of incoming) {
    const key = approvalKeyOf(record);
    const previous = merged.get(key);
    merged.set(key, previous ? mergeToolApprovalRecordPair(previous, record) : record);
  }
  return [...merged.values()];
}
