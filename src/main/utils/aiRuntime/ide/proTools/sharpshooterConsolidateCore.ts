/**
 * sharpshooterConsolidateCore — Sharpshooter 记忆整理核心
 *
 * 对已有记录执行合并去重、冲突取代与拒绝归档，并输出有界、确定性排序的状态。
 */

import {
  addRejectedSharpshooterRecord,
  appendSharpshooterEvent,
  normalizeSharpshooterCandidates,
} from './sharpshooterConsolidateOpsCore';
import type {
  SharpshooterConsolidationResult,
  SharpshooterConsolidationStats,
  SharpshooterConsolidateInput,
} from './sharpshooterConsolidateTypes';
import {
  allocateSharpshooterId,
  candidateWinsSharpshooterConflict,
  cloneSharpshooterMemoryRecord,
  createSharpshooterMemoryRecord,
  findSharpshooterMemoryMatch,
  mergeSharpshooterMemoryRecord,
} from './sharpshooterMemoryRecordCore';
import { boundSharpshooterHistory, boundSharpshooterMemories } from './sharpshooterMemorySchemaCore';
import {
  clampSharpshooterLimit,
  normalizeSharpshooterConfidence,
  SHARPSHOOTER_HISTORY_DEFAULT_LIMIT,
  SHARPSHOOTER_HISTORY_HARD_LIMIT,
  SHARPSHOOTER_MEMORY_DEFAULT_QUOTA,
  SHARPSHOOTER_MEMORY_HARD_QUOTA,
} from './sharpshooterMemoryTypes';

export type {
  SharpshooterConsolidateInput,
  SharpshooterConsolidateOptions,
  SharpshooterConsolidationResult,
  SharpshooterConsolidationStats,
} from './sharpshooterConsolidateTypes';

/** 默认合并阈值 */
export const SHARPSHOOTER_MERGE_THRESHOLD = 0.82;

/** 默认冲突阈值 */
export const SHARPSHOOTER_CONFLICT_THRESHOLD = 0.45;

/** 默认最低置信度 */
export const SHARPSHOOTER_MIN_CONFIDENCE = 0.2;

/** 整理候选记忆 */
export function consolidateSharpshooterMemories(
  input: SharpshooterConsolidateInput,
): SharpshooterConsolidationResult {
  /** 整理选项 */
  const options = input.options ?? {};
  /** 当前时间 */
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now) ? Math.max(0, Math.floor(options.now)) : Date.now();
  /** 合并阈值 */
  const mergeThreshold = normalizeSharpshooterConfidence(options.mergeThreshold, SHARPSHOOTER_MERGE_THRESHOLD);
  /** 冲突阈值 */
  const conflictThreshold = normalizeSharpshooterConfidence(options.conflictThreshold, SHARPSHOOTER_CONFLICT_THRESHOLD);
  /** 最低置信度 */
  const minConfidence = normalizeSharpshooterConfidence(options.minConfidence, SHARPSHOOTER_MIN_CONFIDENCE);
  /** 记忆配额 */
  const maxMemories = clampSharpshooterLimit({
    value: options.maxMemories,
    fallback: SHARPSHOOTER_MEMORY_DEFAULT_QUOTA,
    min: 0,
    max: SHARPSHOOTER_MEMORY_HARD_QUOTA,
  });
  /** 历史上限 */
  const maxHistory = clampSharpshooterLimit({
    value: options.maxHistory,
    fallback: SHARPSHOOTER_HISTORY_DEFAULT_LIMIT,
    min: 0,
    max: SHARPSHOOTER_HISTORY_HARD_LIMIT,
  });
  /** 整理统计 */
  const stats: SharpshooterConsolidationStats = { added: 0, merged: 0, superseded: 0, rejected: 0, dropped: 0 };
  /** 新增标识 */
  const addedIds: string[] = [];
  /** 合并标识 */
  const mergedIds: string[] = [];
  /** 被取代标识 */
  const supersededIds: string[] = [];
  /** 被拒绝标识 */
  const rejectedIds: string[] = [];
  /** 记忆记录 */
  const records = (input.existing ?? []).map(cloneSharpshooterMemoryRecord);
  /** 记录索引 */
  const recordById = new Map(records.map((record) => [record.id, record]));
  /** 已占用记录标识 */
  const usedIds = new Set(records.map((record) => record.id));
  /** 历史事件 */
  const events = (input.history ?? []).map((event) => ({ ...event }));
  /** 已占用事件标识 */
  const eventIds = new Set(events.map((event) => event.id));
  /** 排序后的候选 */
  const candidates = normalizeSharpshooterCandidates(input.candidates, now, stats);
  for (const candidate of candidates) {
    if (candidate.confidence < minConfidence) {
      addRejectedSharpshooterRecord({
        candidate,
        reason: 'low-confidence',
        now,
        records,
        recordById,
        usedIds,
        events,
        eventIds,
        stats,
        rejectedIds,
      });
      continue;
    }
    /** 当前活跃记录 */
    const activeRecords = records.filter((record) => record.status === 'active');
    /** 最佳匹配 */
    const match = findSharpshooterMemoryMatch(activeRecords, candidate, { mergeThreshold, conflictThreshold });
    if (!match) {
      /** 新记录标识 */
      const id = allocateSharpshooterId(candidate.id, usedIds);
      usedIds.add(id);
      /** 新记录 */
      const record = createSharpshooterMemoryRecord(candidate, { id, now });
      records.push(record);
      recordById.set(id, record);
      stats.added += 1;
      addedIds.push(id);
      appendSharpshooterEvent({
        events,
        usedIds: eventIds,
        payload: { type: 'added', at: now, memoryId: id, source: candidate.source },
      });
      continue;
    }
    if (!match.conflict) {
      /** 合并后的记录 */
      const merged = mergeSharpshooterMemoryRecord(match.record, candidate, now);
      /** 原记录位置 */
      const index = records.findIndex((record) => record.id === merged.id);
      if (index >= 0) {
        records[index] = merged;
      }
      recordById.set(merged.id, merged);
      stats.merged += 1;
      mergedIds.push(merged.id);
      appendSharpshooterEvent({
        events,
        usedIds: eventIds,
        payload: { type: 'merged', at: now, memoryId: merged.id, relatedId: candidate.id, source: candidate.source },
      });
      continue;
    }
    if (candidateWinsSharpshooterConflict(candidate, match.record)) {
      /** 取代者标识 */
      const id = allocateSharpshooterId(candidate.id, usedIds);
      usedIds.add(id);
      /** 取代者记录 */
      const record = createSharpshooterMemoryRecord(candidate, { id, now });
      match.record.status = 'superseded';
      match.record.supersededBy = id;
      match.record.updatedAt = now;
      records.push(record);
      recordById.set(id, record);
      stats.added += 1;
      addedIds.push(id);
      stats.superseded += 1;
      supersededIds.push(match.record.id);
      appendSharpshooterEvent({
        events,
        usedIds: eventIds,
        payload: {
          type: 'superseded',
          at: now,
          memoryId: match.record.id,
          relatedId: id,
          source: candidate.source,
          reason: 'conflict',
        },
      });
      continue;
    }
    addRejectedSharpshooterRecord({
      candidate,
      reason: 'conflict',
      relatedId: match.record.id,
      now,
      records,
      recordById,
      usedIds,
      events,
      eventIds,
      stats,
      rejectedIds,
    });
  }
  return {
    state: {
      memories: boundSharpshooterMemories(records, maxMemories),
      history: boundSharpshooterHistory(events, maxHistory),
    },
    stats,
    addedIds,
    mergedIds,
    supersededIds,
    rejectedIds,
  };
}
