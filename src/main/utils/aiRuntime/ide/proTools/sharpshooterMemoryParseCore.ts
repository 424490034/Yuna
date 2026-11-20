/**
 * sharpshooterMemoryParseCore — Sharpshooter 记忆状态结构校验
 *
 * 严格校验记录与历史字段，非法数据返回 null，供持久化读取使用。
 */

import {
  isSharpshooterMemoryEventType,
  isSharpshooterMemoryKind,
  isSharpshooterMemorySource,
  isSharpshooterMemoryStatus,
  normalizeSharpshooterConfidence,
  normalizeSharpshooterStringList,
  SHARPSHOOTER_SOURCE_RANK,
  type SharpshooterMemoryEvent,
  type SharpshooterMemoryRecord,
  type SharpshooterMemorySource,
  type SharpshooterMemoryState,
} from './sharpshooterMemoryTypes';

/** 读取必填非空字符串 */
function readRequiredString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  /** 去空白后的值 */
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 读取必填时间戳 */
function readTimestamp(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.floor(value);
}

/** 读取标签列表 */
function readTags(value: unknown): string[] | null {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  /** 校验后的标签 */
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      return null;
    }
    tags.push(item);
  }
  return normalizeSharpshooterStringList(tags);
}

/** 读取来源列表 */
function readSources(value: unknown, fallback: SharpshooterMemorySource): SharpshooterMemorySource[] | null {
  if (value === undefined) {
    return [fallback];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  /** 去重来源集合 */
  const sources = new Set<SharpshooterMemorySource>();
  for (const item of value) {
    if (!isSharpshooterMemorySource(item)) {
      return null;
    }
    sources.add(item);
  }
  if (sources.size === 0) {
    sources.add(fallback);
  }
  return [...sources].sort((left, right) => SHARPSHOOTER_SOURCE_RANK[left] - SHARPSHOOTER_SOURCE_RANK[right]);
}

/** 解析单条记忆记录 */
export function parseSharpshooterMemoryRecord(raw: unknown): SharpshooterMemoryRecord | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始记录字段 */
  const value = raw as Record<string, unknown>;
  /** 记录标识 */
  const id = readRequiredString(value.id);
  /** 去重键 */
  const dedupeKey = readRequiredString(value.dedupeKey);
  /** 正文 */
  const text = readRequiredString(value.text);
  /** 创建时间 */
  const createdAt = readTimestamp(value.createdAt);
  /** 更新时间 */
  const updatedAt = readTimestamp(value.updatedAt);
  if (!id || !dedupeKey || !text || createdAt === null || updatedAt === null) {
    return null;
  }
  if (!isSharpshooterMemoryKind(value.kind) || !isSharpshooterMemorySource(value.source)) {
    return null;
  }
  if (!isSharpshooterMemoryStatus(value.status)) {
    return null;
  }
  if (typeof value.confidence !== 'number' || !Number.isFinite(value.confidence)) {
    return null;
  }
  /** 标签 */
  const tags = readTags(value.tags);
  /** 来源列表 */
  const sources = readSources(value.sources, value.source);
  if (!tags || !sources) {
    return null;
  }
  /** 被取代记录标识 */
  const supersededBy = value.supersededBy === undefined ? undefined : readRequiredString(value.supersededBy);
  /** 拒绝原因 */
  const rejectedReason = value.rejectedReason === undefined ? undefined : readRequiredString(value.rejectedReason);
  if (value.supersededBy !== undefined && !supersededBy) {
    return null;
  }
  if (value.rejectedReason !== undefined && !rejectedReason) {
    return null;
  }
  /** 校验后的记录 */
  const record: SharpshooterMemoryRecord = {
    id,
    dedupeKey,
    kind: value.kind,
    text,
    source: value.source,
    confidence: normalizeSharpshooterConfidence(value.confidence),
    tags,
    createdAt,
    updatedAt,
    status: value.status,
    sources,
  };
  if (supersededBy) {
    record.supersededBy = supersededBy;
  }
  if (rejectedReason) {
    record.rejectedReason = rejectedReason;
  }
  return record;
}

/** 解析单条历史事件 */
export function parseSharpshooterMemoryEvent(raw: unknown): SharpshooterMemoryEvent | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始事件字段 */
  const value = raw as Record<string, unknown>;
  /** 事件标识 */
  const id = readRequiredString(value.id);
  /** 记忆标识 */
  const memoryId = readRequiredString(value.memoryId);
  /** 发生时间 */
  const at = readTimestamp(value.at);
  if (!id || !memoryId || at === null) {
    return null;
  }
  if (!isSharpshooterMemoryEventType(value.type) || !isSharpshooterMemorySource(value.source)) {
    return null;
  }
  /** 对照记忆标识 */
  const relatedId = value.relatedId === undefined ? undefined : readRequiredString(value.relatedId);
  /** 事件原因 */
  const reason = value.reason === undefined ? undefined : readRequiredString(value.reason);
  if (value.relatedId !== undefined && !relatedId) {
    return null;
  }
  if (value.reason !== undefined && !reason) {
    return null;
  }
  /** 校验后的事件 */
  const event: SharpshooterMemoryEvent = {
    id,
    type: value.type,
    at,
    memoryId,
    source: value.source,
  };
  if (relatedId) {
    event.relatedId = relatedId;
  }
  if (reason) {
    event.reason = reason;
  }
  return event;
}

/** 解析记忆状态 */
export function parseSharpshooterMemoryState(raw: unknown): SharpshooterMemoryState | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始状态字段 */
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.memories) || !Array.isArray(value.history)) {
    return null;
  }
  /** 记录列表 */
  const memories: SharpshooterMemoryRecord[] = [];
  /** 已占用记录标识 */
  const memoryIds = new Set<string>();
  for (const item of value.memories) {
    /** 解析后的记录 */
    const record = parseSharpshooterMemoryRecord(item);
    if (!record || memoryIds.has(record.id)) {
      return null;
    }
    memoryIds.add(record.id);
    memories.push(record);
  }
  /** 事件列表 */
  const history: SharpshooterMemoryEvent[] = [];
  /** 已占用事件标识 */
  const eventIds = new Set<string>();
  for (const item of value.history) {
    /** 解析后的事件 */
    const event = parseSharpshooterMemoryEvent(item);
    if (!event || eventIds.has(event.id)) {
      return null;
    }
    eventIds.add(event.id);
    history.push(event);
  }
  return { memories, history };
}
