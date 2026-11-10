/**
 * chatLatencyTraceStageRecord — 阶段条目物化为汇总记录（纯函数）
 */
import type { ChatStageRecord } from './chatLatencyTraceTypes';
import type { StageEntry } from './chatLatencyTraceStore';

/**
 * 把阶段条目物化为阶段记录（未闭合用收尾时刻补齐）
 * @param entry 阶段条目
 * @param fallbackEndedAt 未闭合时的收尾时刻
 */
export function toStageRecord(entry: StageEntry, fallbackEndedAt: number): ChatStageRecord {
  const endedAt = entry.endedAt ?? fallbackEndedAt;
  const tags = { ...entry.tags, ...entry.endTags };
  const step = tags.step;
  return {
    name: entry.name,
    ...(typeof step === 'number' ? { step } : {}),
    startedAt: entry.startedAt,
    endedAt,
    durationMs: Math.max(0, endedAt - entry.startedAt),
    outcome: entry.outcome,
    tags,
  };
}
