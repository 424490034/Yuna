import { beginRuntimeSpan, emitRuntimeEvent } from './runtimeObservabilityHost';
import type {
  ChatStageHandle,
  ChatStageOutcome,
  ChatStageRecord,
  ChatStageTagValue,
  ChatTurnCacheDelta,
  ChatTurnFinishInput,
  ChatTurnLatencySummary,
  CreateTurnLatencyCollectorInput,
  TurnLatencyCollector,
} from './chatLatencyTraceTypes';
import {
  CHAT_LATENCY_SPAN_PREFIX,
  CHAT_TURN_LATENCY_EVENT,
} from './chatLatencyTraceTypes';
import {
  debugDegrade,
  diffSnapshot,
  emptySnapshot,
  isChatLatencyTraceEnabled,
  nextTurnId,
  noopHandle,
  normalizeUsage,
  pushRecent,
  readCacheSnapshot,
  readChatLatencySampleRate,
  roundTo,
  safeNow,
  summarizeError,
  type StageEntry,
} from './chatLatencyTraceStore';
import { toStageRecord } from './chatLatencyTraceStageRecord';
export function createTurnLatencyCollector(
  input: CreateTurnLatencyCollectorInput,
): TurnLatencyCollector {
  const now = input.now ?? (() => Date.now());
  const random = input.random ?? Math.random;
  const startedAt = safeNow(now);
  const turnId = nextTurnId(startedAt);
  // 采样判定：仅在开关开启时执行，random 异常按未命中处理
  let sampled = false;
  if (isChatLatencyTraceEnabled()) {
    try {
      sampled = random() < readChatLatencySampleRate();
    } catch (error) {
      debugDegrade('采样判定', error);
    }
  }
  const active = sampled;
  // 阶段条目累积区（含未闭合）
  const stageEntries: StageEntry[] = [];
  // 轮首缓存基线
  let cacheBaseline: ChatTurnCacheDelta | null = null;
  // TTFT（毫秒）与首个可见 token 标记
  let ttftMs: number | null = null;
  let firstTokenMarked = false;
  // 文本增量包数
  let streamDeltas = 0;
  // stream 阶段耗时（毫秒）
  let streamMs: number | null = null;
  // 收尾幂等标记与结果
  let finished = false;
  let finishedSummary: ChatTurnLatencySummary | null = null;
  /** 记录 stream 阶段耗时（取首个闭合的 stream 记录） */
  const captureStreamMs = (entry: StageEntry): void => {
    if (entry.name === `${CHAT_LATENCY_SPAN_PREFIX}turn.stream` && streamMs === null && entry.endedAt !== null) {
      streamMs = Math.max(0, entry.endedAt - entry.startedAt);
    }
  };
  /** 开阶段 span */
  const stage = (
    name: string,
    tags: Record<string, ChatStageTagValue> = {},
  ): ChatStageHandle => {
    const fullName = `${CHAT_LATENCY_SPAN_PREFIX}${name}`;
    if (!active) {
      return noopHandle(fullName);
    }
    const entry: StageEntry = {
      name: fullName,
      startedAt: safeNow(now),
      tags: { ...tags },
      endedAt: null,
      outcome: 'unclosed',
      endTags: {},
    };
    stageEntries.push(entry);
    // span 结束器：开启失败时保持 null，阶段仍会以 unclosed 落汇总
    let spanEnd: ((extra?: Record<string, string | number | boolean>) => unknown) | null = null;
    try {
      spanEnd = beginRuntimeSpan(fullName, { ...tags });
    } catch (error) {
      debugDegrade(`阶段开启 ${fullName}`, error);
    }
    // 是否已闭合与首次闭合记录（保证 end 幂等）
    let settled = false;
    let firstRecord: ChatStageRecord | undefined;
    /** 幂等闭合：只写一次 span、只落一条记录 */
    const settle = (
      outcome: ChatStageOutcome,
      extra?: Record<string, ChatStageTagValue>,
    ): ChatStageRecord | undefined => {
      if (settled) {
        return firstRecord;
      }
      settled = true;
      entry.endedAt = safeNow(now);
      entry.outcome = outcome;
      entry.endTags = { ...(extra ?? {}) };
      if (spanEnd) {
        try {
          spanEnd({ ...(extra ?? {}), outcome });
        } catch (error) {
          debugDegrade(`span 结束 ${fullName}`, error);
        }
      }
      captureStreamMs(entry);
      firstRecord = toStageRecord(entry, entry.endedAt);
      return firstRecord;
    };
    return {
      name: fullName,
      end: (extra?: Record<string, ChatStageTagValue>) => settle('ok', extra),
      fail: (error: unknown) => {
        settle('error', { error: summarizeError(error) });
      },
    };
  };
  /** 同步包裹（异常透传，仅补 outcome） */
  const wrap = <T>(
    name: string,
    fn: () => T,
    tags?: Record<string, ChatStageTagValue>,
  ): T => {
    if (!active) {
      return fn();
    }
    const handle = stage(name, tags);
    try {
      const result = fn();
      handle.end();
      return result;
    } catch (error) {
      handle.fail(error);
      throw error;
    }
  };
  /** 异步包裹（异常透传，仅补 outcome） */
  const wrapAsync = async <T>(
    name: string,
    fn: () => Promise<T>,
    tags?: Record<string, ChatStageTagValue>,
  ): Promise<T> => {
    if (!active) {
      return fn();
    }
    const handle = stage(name, tags);
    try {
      const result = await fn();
      handle.end();
      return result;
    } catch (error) {
      handle.fail(error);
      throw error;
    }
  };
  /** 记录缓存基线（读取失败按空快照） */
  const markCacheBaseline = (): void => {
    if (active) {
      cacheBaseline = readCacheSnapshot();
    }
  };
  /** 记录 TTFT（仅首个 text-delta 生效） */
  const markFirstToken = (kind: 'text-delta' | 'tool-call' | 'think' | 'error'): void => {
    if (!active || firstTokenMarked || kind !== 'text-delta') {
      return;
    }
    firstTokenMarked = true;
    ttftMs = Math.max(0, safeNow(now) - startedAt);
  };
  /** 流式增量计数 */
  const countDelta = (): void => {
    if (active) {
      streamDeltas += 1;
    }
  };
  /** 收尾：发事件 + 写环形缓存（幂等：重复调用返回同一汇总） */
  const finish = (finishInput: ChatTurnFinishInput): ChatTurnLatencySummary | null => {
    if (!active) {
      return null;
    }
    if (finished) {
      return finishedSummary;
    }
    finished = true;
    try {
      const endedAt = safeNow(now);
      // 未闭合阶段以收尾时刻补齐，状态保持 unclosed
      for (const entry of stageEntries) {
        if (entry.endedAt === null) {
          entry.endedAt = endedAt;
        }
      }
      const usage = finishInput.usage ? normalizeUsage(finishInput.usage) : undefined;
      const outputTokens = usage?.outputTokens ?? Math.max(0, finishInput.outputTokens);
      const finalStreamMs = finishInput.streamMs ?? streamMs;
      const summary: ChatTurnLatencySummary = {
        threadId: input.threadId,
        turnId,
        modelId: input.modelId,
        ...(input.vendorId ? { vendorId: input.vendorId } : {}),
        sampled: true,
        startedAt,
        endedAt,
        durationMs: Math.max(0, endedAt - startedAt),
        ttftMs,
        streamMs: finalStreamMs,
        streamDeltas,
        outputTokens,
        tokensPerSecond: finalStreamMs !== null && finalStreamMs > 0
          ? roundTo(outputTokens / (finalStreamMs / 1000), 2)
          : null,
        stages: stageEntries
          .map((entry) => toStageRecord(entry, endedAt))
          .sort((left, right) => left.startedAt - right.startedAt),
        cache: diffSnapshot(readCacheSnapshot(), cacheBaseline ?? emptySnapshot()),
        ...(usage ? { usage } : {}),
        cacheHit: (usage?.cacheReadTokens ?? 0) > 0,
        outcome: finishInput.outcome,
      };
      try {
        emitRuntimeEvent(CHAT_TURN_LATENCY_EVENT, summary);
      } catch (error) {
        debugDegrade('汇总事件发布', error);
      }
      try {
        pushRecent(summary);
      } catch (error) {
        debugDegrade('汇总写入环形缓存', error);
      }
      finishedSummary = summary;
      return summary;
    } catch (error) {
      debugDegrade('轮次收尾', error);
      return null;
    }
  };
  return { turnId, stage, wrap, wrapAsync, markCacheBaseline, markFirstToken, countDelta, finish };
}
