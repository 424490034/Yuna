/**
 * sharpshooterConsolidateOpsCore — Sharpshooter 整理辅助操作
 *
 * 负责事件追加、候选归一化去重与拒绝归档，保持整理主流程精简。
 */

import { buildSharpshooterDedupeKey } from './sharpshooterExtractCore';
import {
  allocateSharpshooterId,
  createSharpshooterMemoryRecord,
  mergeSharpshooterCandidates,
} from './sharpshooterMemoryRecordCore';
import type {
  SharpshooterConsolidationStats,
} from './sharpshooterConsolidateTypes';
import {
  compareSharpshooterStrings,
  isSharpshooterMemoryKind,
  isSharpshooterMemorySource,
  normalizeSharpshooterConfidence,
  normalizeSharpshooterStringList,
  normalizeSharpshooterText,
  SHARPSHOOTER_KIND_RANK,
  type SharpshooterMemoryCandidate,
  type SharpshooterMemoryEvent,
  type SharpshooterMemoryRecord,
} from './sharpshooterMemoryTypes';

/** 事件追加参数 */
export interface AppendSharpshooterEventInput {
  /** 事件类型 */
  type: SharpshooterMemoryEvent['type'];
  /** 发生时间 */
  at: number;
  /** 关联记忆标识 */
  memoryId: string;
  /** 触发来源 */
  source: SharpshooterMemoryEvent['source'];
  /** 对照记忆标识 */
  relatedId?: string;
  /** 事件原因 */
  reason?: string;
}

/** 追加一条历史事件 */
export function appendSharpshooterEvent(input: {
  events: SharpshooterMemoryEvent[];
  usedIds: Set<string>;
  payload: AppendSharpshooterEventInput;
}): void {
  /** 基础事件标识 */
  const base = `evt-${input.payload.at}-${input.payload.type}-${input.payload.memoryId}`;
  /** 最终事件标识 */
  const id = allocateSharpshooterId(base, input.usedIds);
  input.usedIds.add(id);
  /** 完整事件 */
  const event: SharpshooterMemoryEvent = {
    id,
    type: input.payload.type,
    at: input.payload.at,
    memoryId: input.payload.memoryId,
    source: input.payload.source,
  };
  if (input.payload.relatedId) {
    event.relatedId = input.payload.relatedId;
  }
  if (input.payload.reason) {
    event.reason = input.payload.reason;
  }
  input.events.push(event);
}

/** 候选排序：创建时间、类别、标识 */
function compareCandidates(left: SharpshooterMemoryCandidate, right: SharpshooterMemoryCandidate): number {
  if (left.createdAt !== right.createdAt) {
    return left.createdAt - right.createdAt;
  }
  /** 类别差 */
  const kindDiff = SHARPSHOOTER_KIND_RANK[left.kind] - SHARPSHOOTER_KIND_RANK[right.kind];
  if (kindDiff !== 0) {
    return kindDiff;
  }
  return compareSharpshooterStrings(left.id, right.id);
}

/** 归一化候选并合并同批重复项 */
export function normalizeSharpshooterCandidates(
  candidates: readonly SharpshooterMemoryCandidate[],
  now: number,
  stats: SharpshooterConsolidationStats,
): SharpshooterMemoryCandidate[] {
  /** 去重后的候选表 */
  const byKey = new Map<string, SharpshooterMemoryCandidate>();
  for (const candidate of candidates) {
    /** 归一化正文 */
    const text = normalizeSharpshooterText(candidate.text ?? '');
    if (text.length === 0 || !isSharpshooterMemoryKind(candidate.kind) || !isSharpshooterMemorySource(candidate.source)) {
      stats.dropped += 1;
      continue;
    }
    /** 去重键 */
    const rawDedupeKey = typeof candidate.dedupeKey === 'string' ? candidate.dedupeKey.trim() : '';
    const dedupeKey = rawDedupeKey || buildSharpshooterDedupeKey(candidate.kind, text);
    /** 归一化候选 */
    const normalized: SharpshooterMemoryCandidate = {
      ...candidate,
      text,
      dedupeKey,
      confidence: normalizeSharpshooterConfidence(candidate.confidence),
      tags: normalizeSharpshooterStringList(candidate.tags ?? []),
      createdAt:
        typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt)
          ? Math.max(0, Math.floor(candidate.createdAt))
          : now,
    };
    /** 已存在的同键候选 */
    const existing = byKey.get(dedupeKey);
    if (existing) {
      byKey.set(dedupeKey, mergeSharpshooterCandidates(existing, normalized));
      stats.dropped += 1;
      continue;
    }
    byKey.set(dedupeKey, normalized);
  }
  return [...byKey.values()].sort(compareCandidates);
}

/** 追加拒绝记录输入 */
export interface AddRejectedRecordInput {
  /** 候选记忆 */
  candidate: SharpshooterMemoryCandidate;
  /** 拒绝原因 */
  reason: string;
  /** 对照记忆标识 */
  relatedId?: string;
  /** 当前时间 */
  now: number;
  /** 记录列表 */
  records: SharpshooterMemoryRecord[];
  /** 记录索引 */
  recordById: Map<string, SharpshooterMemoryRecord>;
  /** 已占用记录标识 */
  usedIds: Set<string>;
  /** 历史事件 */
  events: SharpshooterMemoryEvent[];
  /** 已占用事件标识 */
  eventIds: Set<string>;
  /** 统计 */
  stats: SharpshooterConsolidationStats;
  /** 被拒绝标识 */
  rejectedIds: string[];
}

/** 追加被拒绝记录 */
export function addRejectedSharpshooterRecord(input: AddRejectedRecordInput): void {
  /** 分配后的记录标识 */
  const id = allocateSharpshooterId(input.candidate.id, input.usedIds);
  input.usedIds.add(id);
  /** 拒绝记录 */
  const record = createSharpshooterMemoryRecord(input.candidate, { id, now: input.now, status: 'rejected' });
  record.rejectedReason = input.reason;
  if (input.relatedId) {
    record.supersededBy = input.relatedId;
  }
  input.records.push(record);
  input.recordById.set(id, record);
  input.stats.rejected += 1;
  input.rejectedIds.push(id);
  appendSharpshooterEvent({
    events: input.events,
    usedIds: input.eventIds,
    payload: {
      type: 'rejected',
      at: input.now,
      memoryId: id,
      source: input.candidate.source,
      relatedId: input.relatedId,
      reason: input.reason,
    },
  });
}
