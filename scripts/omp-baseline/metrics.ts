/** 基线指标纯函数：只做归一、差分与聚合，不接触 CDP 或应用进程。 */
export interface UsageFacts {
  requests: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  costTotal: number;
}

/** 线程缓存指标，字段与 usageStats:threadMetrics 返回一致。 */
export interface ThreadCacheMetrics {
  turns: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  hitRate: number | null;
  subagentTurns: number;
  subagentInputTokens: number;
  subagentCacheReadTokens: number;
  subagentHitRate: number | null;
  warmRequests: number;
  warmCacheReadTokens: number;
}

/** 单轮延迟摘要，字段从 chat:latencyMetrics 归一而来。 */
export interface LatencyTurn {
  turnId: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  ttftMs: number | null;
  streamMs: number | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  hitRate: number | null;
  outcome: string;
}

/** 单次场景测量快照。 */
export interface BaselineSnapshot {
  usage: UsageFacts;
  thread: ThreadCacheMetrics;
  turns: LatencyTurn[];
}

/** 场景级用量差分。 */
export interface UsageDelta {
  requests: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  costTotal: number;
}

/** 场景级延迟聚合。 */
export interface LatencyAggregate {
  turns: number;
  completed: number;
  failed: number;
  aborted: number;
  durationP50Ms: number;
  durationP95Ms: number;
  ttftP50Ms: number | null;
  ttftP95Ms: number | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  hitRate: number | null;
  tokensPerSecond: number | null;
  cache: CacheAggregate;
}

/** 单轮缓存摘要，用于区分冷轮与热轮。 */
export interface CacheTurnSummary {
  index: number;
  turnId: string;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  hitRate: number | null;
  /** 首 token 延迟（毫秒，用于区分冷轮/热轮的延迟口径） */
  ttftMs: number | null;
  /** 轮耗时（毫秒） */
  durationMs: number;
  cold: boolean;
  warm: boolean;
  outcome: string;
}

/** 场景级缓存聚合，混合命中率与稳态命中率分开口径。 */
export interface CacheAggregate {
  turns: CacheTurnSummary[];
  coldTurns: number;
  warmTurns: number;
  unmeasuredTurns: number;
  blendedHitRate: number | null;
  steadyStateHitRate: number | null;
  steadyStateInputTokens: number;
  steadyStateCacheReadTokens: number;
}

/** 工具调用计数，按工具名累计。 */
export type ToolCallCounts = Record<string, number>;

/** 判断未知值是否为普通对象。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 将未知值安全归一为有限数字。 */
export function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** 将未知值安全归一为字符串。 */
export function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 将未知值安全归一为数字或 null。 */
export function asNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 读取 usageStats:range 的事实字段。 */
export function readUsageFacts(source: unknown): UsageFacts {
  const root = isRecord(source) && isRecord(source.facts) ? source.facts : source;
  const record = isRecord(root) ? root : {};
  return {
    requests: asNumber(record.requests),
    failed: asNumber(record.failed),
    inputTokens: asNumber(record.inputTokens),
    outputTokens: asNumber(record.outputTokens),
    cacheReadTokens: asNumber(record.cacheReadTokens),
    cacheWriteTokens: asNumber(record.cacheWriteTokens),
    totalTokens: asNumber(record.totalTokens),
    costTotal: asNumber(record.costTotal),
  };
}

/** 读取 usageStats:threadMetrics 的指标字段。 */
export function readThreadCacheMetrics(source: unknown): ThreadCacheMetrics {
  const root = isRecord(source) && isRecord(source.metrics) ? source.metrics : source;
  const record = isRecord(root) ? root : {};
  return {
    turns: asNumber(record.turns),
    inputTokens: asNumber(record.inputTokens),
    cacheReadTokens: asNumber(record.cacheReadTokens),
    cacheWriteTokens: asNumber(record.cacheWriteTokens),
    hitRate: asNullableNumber(record.hitRate),
    subagentTurns: asNumber(record.subagentTurns),
    subagentInputTokens: asNumber(record.subagentInputTokens),
    subagentCacheReadTokens: asNumber(record.subagentCacheReadTokens),
    subagentHitRate: asNullableNumber(record.subagentHitRate),
    warmRequests: asNumber(record.warmRequests),
    warmCacheReadTokens: asNumber(record.warmCacheReadTokens),
  };
}

/** 读取 chat:latencyMetrics 的 recent 轮次列表。 */
export function readLatencyTurns(source: unknown): LatencyTurn[] {
  if (!isRecord(source) || !Array.isArray(source.recent)) {
    return [];
  }
  return source.recent.filter(isRecord).map((turn) => {
    const usage = isRecord(turn.usage) ? turn.usage : {};
    return {
      turnId: asString(turn.turnId),
      startedAt: asNumber(turn.startedAt),
      endedAt: asNumber(turn.endedAt),
      durationMs: asNumber(turn.durationMs),
      ttftMs: asNullableNumber(turn.ttftMs),
      streamMs: asNullableNumber(turn.streamMs),
      inputTokens: asNumber(usage.inputTokens),
      outputTokens: asNumber(usage.outputTokens),
      cacheReadTokens: asNumber(usage.cacheReadTokens),
      cacheWriteTokens: asNumber(usage.cacheWriteTokens),
      hitRate: asNullableNumber(usage.hitRate),
      outcome: asString(turn.outcome),
    };
  });
}

/** 计算两次用量事实的增量。 */
export function diffUsageFacts(before: UsageFacts, after: UsageFacts): UsageDelta {
  return {
    requests: Math.max(0, after.requests - before.requests),
    failed: Math.max(0, after.failed - before.failed),
    inputTokens: Math.max(0, after.inputTokens - before.inputTokens),
    outputTokens: Math.max(0, after.outputTokens - before.outputTokens),
    cacheReadTokens: Math.max(0, after.cacheReadTokens - before.cacheReadTokens),
    cacheWriteTokens: Math.max(0, after.cacheWriteTokens - before.cacheWriteTokens),
    totalTokens: Math.max(0, after.totalTokens - before.totalTokens),
    costTotal: Math.max(0, after.costTotal - before.costTotal),
  };
}

/** 按轮次 id 截取本次场景新增的延迟记录。 */
export function diffLatencyTurns(before: LatencyTurn[], after: LatencyTurn[]): LatencyTurn[] {
  const seen = new Set(before.map((turn) => turn.turnId || `${turn.startedAt}-${turn.endedAt}`));
  return after.filter((turn) => !seen.has(turn.turnId || `${turn.startedAt}-${turn.endedAt}`));
}

/** 计算分位数，空集合返回 0。 */
export function percentile(values: number[], ratio: number): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
  return sorted[index] ?? 0;
}

/** 保留指定小数位。 */
function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 聚合逐轮缓存摘要，冷轮与热轮分开统计。 */
export function aggregateCacheTurns(turns: LatencyTurn[]): CacheAggregate {
  const summaries: CacheTurnSummary[] = turns.map((turn, index) => {
    const cold = turn.inputTokens > 0 && turn.cacheReadTokens === 0;
    const warm = turn.inputTokens > 0 && turn.cacheReadTokens > 0;
    return {
      index: index + 1,
      turnId: turn.turnId,
      inputTokens: turn.inputTokens,
      cacheReadTokens: turn.cacheReadTokens,
      cacheWriteTokens: turn.cacheWriteTokens,
      hitRate:
        turn.inputTokens > 0
          ? roundTo((turn.cacheReadTokens / turn.inputTokens) * 100, 2)
          : null,
      ttftMs: turn.ttftMs,
      durationMs: turn.durationMs,
      cold,
      warm,
      outcome: turn.outcome,
    };
  });
  const measuredTurns = summaries.filter((turn) => turn.inputTokens > 0);
  const warmTurns = summaries.filter((turn) => turn.warm);
  const inputTokens = measuredTurns.reduce((sum, turn) => sum + turn.inputTokens, 0);
  const cacheReadTokens = measuredTurns.reduce((sum, turn) => sum + turn.cacheReadTokens, 0);
  const steadyStateInputTokens = warmTurns.reduce((sum, turn) => sum + turn.inputTokens, 0);
  const steadyStateCacheReadTokens = warmTurns.reduce(
    (sum, turn) => sum + turn.cacheReadTokens,
    0,
  );
  return {
    turns: summaries,
    coldTurns: summaries.filter((turn) => turn.cold).length,
    warmTurns: warmTurns.length,
    unmeasuredTurns: summaries.filter((turn) => turn.inputTokens === 0).length,
    blendedHitRate:
      inputTokens > 0 ? roundTo((cacheReadTokens / inputTokens) * 100, 2) : null,
    steadyStateHitRate:
      steadyStateInputTokens > 0
        ? roundTo((steadyStateCacheReadTokens / steadyStateInputTokens) * 100, 2)
        : null,
    steadyStateInputTokens,
    steadyStateCacheReadTokens,
  };
}

/** 聚合本次场景新增轮次的延迟与 token 指标。 */
export function aggregateLatencyTurns(turns: LatencyTurn[]): LatencyAggregate {
  const durations = turns.map((turn) => turn.durationMs).filter((value) => value > 0);
  const ttfts = turns
    .map((turn) => turn.ttftMs)
    .filter((value): value is number => value !== null && value >= 0);
  const inputTokens = turns.reduce((sum, turn) => sum + turn.inputTokens, 0);
  const outputTokens = turns.reduce((sum, turn) => sum + turn.outputTokens, 0);
  const cacheReadTokens = turns.reduce((sum, turn) => sum + turn.cacheReadTokens, 0);
  const cacheWriteTokens = turns.reduce((sum, turn) => sum + turn.cacheWriteTokens, 0);
  const durationSum = durations.reduce((sum, value) => sum + value, 0);
  return {
    turns: turns.length,
    completed: turns.filter((turn) => turn.outcome === 'completed').length,
    failed: turns.filter((turn) => turn.outcome === 'failed').length,
    aborted: turns.filter((turn) => turn.outcome === 'aborted').length,
    durationP50Ms: Math.round(percentile(durations, 0.5)),
    durationP95Ms: Math.round(percentile(durations, 0.95)),
    ttftP50Ms: ttfts.length > 0 ? Math.round(percentile(ttfts, 0.5)) : null,
    ttftP95Ms: ttfts.length > 0 ? Math.round(percentile(ttfts, 0.95)) : null,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    hitRate: inputTokens > 0 ? roundTo((cacheReadTokens / inputTokens) * 100, 2) : null,
    tokensPerSecond:
      durationSum > 0 && outputTokens > 0
        ? roundTo(outputTokens / (durationSum / 1000), 2)
        : null,
    cache: aggregateCacheTurns(turns),
  };
}

/** 递归统计消息结构里的工具调用片段。 */
export function countToolCalls(messages: unknown[]): ToolCallCounts {
  const counts: ToolCallCounts = {};
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          visit(JSON.parse(trimmed) as unknown);
        } catch {
          // 普通文本保持忽略。
        }
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    if (!isRecord(value)) {
      return;
    }
    const type = asString(value.type);
    const name = asString(value.name) || asString(value.toolName);
    if (name && /tool/i.test(type)) {
      counts[name] = (counts[name] ?? 0) + 1;
    }
    for (const child of Object.values(value)) {
      visit(child);
    }
  };
  for (const message of messages) {
    visit(message);
  }
  return counts;
}

/** 合并两组工具调用计数。 */
export function mergeToolCallCounts(left: ToolCallCounts, right: ToolCallCounts): ToolCallCounts {
  const merged: ToolCallCounts = { ...left };
  for (const [name, count] of Object.entries(right)) {
    merged[name] = (merged[name] ?? 0) + count;
  }
  return merged;
}
