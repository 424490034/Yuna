/**
 * 轮次耗时计算逻辑
 * 纯 TypeScript 模块，无 React 依赖
 */

/** 轮次计时信息 */
export interface AcpTurnTiming {
  source: 'live' | 'transcript';
  status: 'running' | 'complete';
  startedAtMs?: number;
  durationMs?: number;
}

/** 后端返回的轮次计时候选条目 */
export interface SessionTurnTimingCandidate {
  normalizedUserText: string;
  userOccurrenceFromTail: number;
  durationMs: number;
}

/**
 * 将历史轮次计时候选列表与用户消息列表对齐
 * 从后向前匹配，返回以用户消息 createdAt 为键的计时映射
 */
export function alignHistoricalTurnTimings(
  candidates: SessionTurnTimingCandidate[],
  userTurns: Array<{ text: string; createdAt: string }>,
): Map<string, AcpTurnTiming> {
  const result = new Map<string, AcpTurnTiming>();
  // 从后向前匹配
  for (let i = 0; i < userTurns.length; i++) {
    const candidate = candidates.find((c) => c.userOccurrenceFromTail === userTurns.length - i);
    if (candidate) {
      result.set(userTurns[i].createdAt, {
        source: 'transcript',
        status: 'complete',
        durationMs: candidate.durationMs,
      });
    }
  }
  return result;
}