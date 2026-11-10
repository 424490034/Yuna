/**
 * chatLatencyTraceStore — 轮次耗时采集器状态、缓存计数与查询
 */
import { aiLogger } from '../../../logger';
import type {
  ChatCacheDelta,
  ChatStageHandle,
  ChatStageOutcome,
  ChatStageTagValue,
  ChatTurnCacheDelta,
  ChatTurnLatencySummary,
  ChatTurnUsageInput,
  ChatTurnUsageSummary,
} from './chatLatencyTraceTypes';
import {
  CHAT_LATENCY_ERROR_MAX_CHARS,
  CHAT_LATENCY_RECENT_LIMIT,
  CHAT_LATENCY_SAMPLE_ENV,
  CHAT_LATENCY_TRACE_ENV,
} from './chatLatencyTraceTypes';
/** 开关快照（进程内只读一次） */
let traceEnabledCache: boolean | null = null;
/** 采样率快照（进程内只读一次） */
let sampleRateCache: number | null = null;
/** 每会话最近轮次环形缓存 */
const recentByThread = new Map<string, ChatTurnLatencySummary[]>();
/** 轮 id 进程内序号 */
let turnSequence = 0;
/** 缓存计数读取器（由各缓存模块注册，未注册时按全 0 计） */
let cacheStatsReader: (() => ChatTurnCacheDelta) | null = null;
/** 降级日志：debug 级别，日志通道自身失败时静默 */
export function debugDegrade(scene: string, error: unknown): void {
  try {
    aiLogger.debug(`[chatLatencyTrace] ${scene} 降级`, error);
  } catch {
    // 日志失败不影响主链路
  }
}
/** 空单类增量 */
export function emptyDelta(): ChatCacheDelta {
  return { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0 };
}
/** 空四类快照 */
export function emptySnapshot(): ChatTurnCacheDelta {
  return { tokenizer: emptyDelta(), message: emptyDelta(), stablePrefix: emptyDelta(), readFile: emptyDelta() };
}
/** 读取四类缓存计数快照；读取器异常或未注册按全 0 处理 */
export function readCacheSnapshot(): ChatTurnCacheDelta {
  if (!cacheStatsReader) {
    return emptySnapshot();
  }
  try {
    return cacheStatsReader();
  } catch (error) {
    debugDegrade('缓存计数读取', error);
    return emptySnapshot();
  }
}
/**
 * 注册四类缓存计数读取器（各缓存模块的 B 任务接入点）。
 * 返回注销函数；重复注册以后者为准。
 */
export function registerChatLatencyCacheStatsReader(
  reader: () => ChatTurnCacheDelta,
): () => void {
  cacheStatsReader = reader;
  return () => {
    if (cacheStatsReader === reader) {
      cacheStatsReader = null;
    }
  };
}
/** 逐桶求差（负数按 0 计，容忍计数器重置） */
export function diffDelta(after: ChatCacheDelta, before: ChatCacheDelta): ChatCacheDelta {
  return {
    hit: Math.max(0, after.hit - before.hit),
    miss: Math.max(0, after.miss - before.miss),
    evict: Math.max(0, after.evict - before.evict),
    invalidate: Math.max(0, after.invalidate - before.invalidate),
    skip: Math.max(0, after.skip - before.skip),
  };
}
/** 四类快照求差 */
export function diffSnapshot(after: ChatTurnCacheDelta, before: ChatTurnCacheDelta): ChatTurnCacheDelta {
  return {
    tokenizer: diffDelta(after.tokenizer, before.tokenizer),
    message: diffDelta(after.message, before.message),
    stablePrefix: diffDelta(after.stablePrefix, before.stablePrefix),
    readFile: diffDelta(after.readFile, before.readFile),
  };
}
/** 错误摘要：折叠空白并截断到 200 字符，只取消息本体 */
export function summarizeError(error: unknown): string {
  let text: string;
  if (error instanceof Error) {
    text = error.message || error.name;
  } else if (typeof error === 'string') {
    text = error;
  } else {
    try {
      text = typeof error === 'object' && error !== null ? JSON.stringify(error) : String(error);
    } catch {
      text = 'unknown-error';
    }
  }
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > CHAT_LATENCY_ERROR_MAX_CHARS
    ? normalized.slice(0, CHAT_LATENCY_ERROR_MAX_CHARS)
    : normalized;
}
/** 安全读取时钟：异常或非有限值按 0 计 */
export function safeNow(now: () => number): number {
  try {
    const value = now();
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}
/** 定点取整（仅供吞吐与命中率） */
export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
/** 归一化用量并计算命中率 */
export function normalizeUsage(usage: ChatTurnUsageInput): ChatTurnUsageSummary {
  const inputTokens = Math.max(0, usage.inputTokens);
  const cacheReadTokens = Math.max(0, usage.cacheReadTokens);
  return {
    inputTokens,
    outputTokens: Math.max(0, usage.outputTokens),
    cacheReadTokens,
    cacheWriteTokens: Math.max(0, usage.cacheWriteTokens ?? 0),
    hitRate: inputTokens > 0 ? roundTo(cacheReadTokens / inputTokens, 4) : null,
  };
}
/** 判断追踪是否开启（缺省关闭，仅 1|on 开启） */
export function isChatLatencyTraceEnabled(): boolean {
  if (traceEnabledCache !== null) {
    return traceEnabledCache;
  }
  let enabled = false;
  try {
    const raw = process.env[CHAT_LATENCY_TRACE_ENV]?.trim().toLowerCase();
    enabled = raw === '1' || raw === 'on';
  } catch {
    enabled = false;
  }
  traceEnabledCache = enabled;
  return enabled;
}
/** 读取采样率（缺省 1，非法值按 1，越界收敛到 0~1） */
export function readChatLatencySampleRate(): number {
  if (sampleRateCache !== null) {
    return sampleRateCache;
  }
  let rate = 1;
  try {
    const raw = process.env[CHAT_LATENCY_SAMPLE_ENV]?.trim();
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        rate = Math.min(1, Math.max(0, parsed));
      }
    }
  } catch {
    rate = 1;
  }
  sampleRateCache = rate;
  return rate;
}
/** 清零开关/采样缓存与环形缓存（仅测试使用） */
export function resetChatLatencyTraceForTest(): void {
  traceEnabledCache = null;
  sampleRateCache = null;
  recentByThread.clear();
  turnSequence = 0;
}
/** 空阶段句柄（关闭或未采样时返回，零副作用） */
export function noopHandle(name: string): ChatStageHandle {
  return { name, end: () => undefined, fail: () => undefined };
}
/** 分配轮 id */
export function nextTurnId(startedAt: number): string {
  turnSequence += 1;
  return `turn_${startedAt.toString(36)}_${turnSequence.toString(36)}`;
}
/** 写入 per-thread 环形缓存（上限 20） */
export function pushRecent(summary: ChatTurnLatencySummary): void {
  const bucket = recentByThread.get(summary.threadId) ?? [];
  bucket.push(summary);
  while (bucket.length > CHAT_LATENCY_RECENT_LIMIT) {
    bucket.shift();
  }
  recentByThread.set(summary.threadId, bucket);
}
/** 读取会话最近一轮汇总 */
export function readLastTurnLatency(threadId: string): ChatTurnLatencySummary | null {
  const bucket = recentByThread.get(threadId);
  return bucket && bucket.length > 0 ? bucket[bucket.length - 1] : null;
}
/** 读取会话最近 N 轮汇总（时间正序，limit 缺省 20 且不超过环形上限） */
export function readRecentTurnLatency(
  threadId: string,
  limit: number = CHAT_LATENCY_RECENT_LIMIT,
): ChatTurnLatencySummary[] {
  const bucket = recentByThread.get(threadId);
  if (!bucket || bucket.length === 0) {
    return [];
  }
  const requested = Number.isFinite(limit) ? Math.floor(limit) : CHAT_LATENCY_RECENT_LIMIT;
  const capped = Math.min(bucket.length, Math.max(0, Math.min(requested, CHAT_LATENCY_RECENT_LIMIT)));
  return bucket.slice(bucket.length - capped);
}
/** 内部阶段条目（开合状态由句柄维护） */
export interface StageEntry {
  /** span 名 */
  name: string;
  /** 开始时间 */
  startedAt: number;
  /** 开阶段标签 */
  tags: Record<string, ChatStageTagValue>;
  /** 结束时间（未闭合为 null） */
  endedAt: number | null;
  /** 结束状态 */
  outcome: ChatStageOutcome;
  /** 结束标签 */
  endTags: Record<string, ChatStageTagValue>;
}
/**
 * 创建单轮采集器。
 * 关闭开关或未命中采样时返回全 no-op；任何打点异常都在内部吞掉。
 */
