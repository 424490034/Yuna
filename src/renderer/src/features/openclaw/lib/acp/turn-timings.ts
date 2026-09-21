/**
 * 轮次耗时计算逻辑
 * 纯 TypeScript 模块，无 React 依赖
 */

import type { AcpTimelineSnapshot } from './timeline-types';
import { acpUserTurns, turnMatchKey } from './openclaw-media-compat';

/** 轮次计时信息 */
export type AcpTurnTiming =
  | { source: 'live'; status: 'running'; startedAtMs: number }
  | { source: 'live' | 'transcript'; status: 'complete'; durationMs: number };

/** 后端返回的轮次计时候选条目 */
export interface SessionTurnTimingCandidate {
  normalizedUserText: string;
  userOccurrenceFromTail: number;
  durationMs: number;
}

/**
 * 将历史轮次计时候选列表匹配到对应的 ACP 轮次
 * 使用 turnMatchKey 匹配 ACP 轮次，排除歧义匹配
 */
export function alignHistoricalTurnTimings(
  snapshot: AcpTimelineSnapshot,
  timings: SessionTurnTimingCandidate[],
): Record<string, AcpTurnTiming> {
  const acpByKey = new Map(acpUserTurns(snapshot).map((turn) => [turnMatchKey(turn), turn]));
  const validTimings = timings.filter((timing) => (
    Number.isFinite(timing.durationMs) && timing.durationMs >= 0
  ));
  const timingKeyCounts = new Map<string, number>();
  for (const timing of validTimings) {
    const key = turnMatchKey(timing);
    timingKeyCounts.set(key, (timingKeyCounts.get(key) ?? 0) + 1);
  }

  const result: Record<string, AcpTurnTiming> = {};
  for (const timing of validTimings) {
    const key = turnMatchKey(timing);
    if (timingKeyCounts.get(key) !== 1) continue;
    const turn = acpByKey.get(key);
    if (!turn) continue;
    result[turn.turnId] = {
      source: 'transcript',
      status: 'complete',
      durationMs: timing.durationMs,
    };
  }
  return result;
}