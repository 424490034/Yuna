/**
 * chatLatencyTraceCore — 单轮对话阶段耗时采集器（span + 汇总 + 环形缓存）
 *
 * 口径：
 * - 默认关闭：`YUNA_CHAT_LATENCY_TRACE` 缺省 off，仅 `1|on` 开启；关闭时零 span、零事件。
 * - 采样：`YUNA_CHAT_LATENCY_SAMPLE`（0~1）缺省 1，`random` 可注入便于测试。
 * - 降级：span/事件/计数器读取全部 try/catch，异常只 debug 一次，绝不抛给主链路。
 * - 脱敏：span 与事件只带计数、枚举与时长，禁止正文与凭据。
 * - 不丢阶段：收尾时未闭合阶段以 `outcome='unclosed'` 出现在汇总里。
 */

import { aiLogger } from '../../../logger';
import { beginRuntimeSpan, emitRuntimeEvent } from './runtimeObservabilityHost';

/** 阶段标签值（仅计数/枚举/时长） */
export type ChatStageTagValue = string | number | boolean;

/** 阶段结束状态 */
export type ChatStageOutcome = 'ok' | 'error' | 'unclosed';

/** 阶段记录 */
export interface ChatStageRecord {
  /** span 名（已带 `chat.latency.` 前缀） */
  name: string;
  /** 轮内步序（多步轮区分实例） */
  step?: number;
  /** 开始时间（毫秒） */
  startedAt: number;
  /** 结束时间（毫秒） */
  endedAt: number;
  /** 耗时（毫秒） */
  durationMs: number;
  /** 结束状态 */
  outcome: ChatStageOutcome;
  /** 脱敏标签 */
  tags: Record<string, ChatStageTagValue>;
}

/** 阶段句柄 */
export interface ChatStageHandle {
  /** span 名 */
  readonly name: string;
  /** 幂等结束：重复调用返回首次记录，不重复写 span */
  end(extra?: Record<string, ChatStageTagValue>): ChatStageRecord | undefined;
  /** 失败结束：outcome='error' + tags.error 摘要（≤200 字符） */
  fail(error: unknown): void;
}

/** 单类缓存计数增量 */
export interface ChatCacheDelta {
  /** 命中次数 */
  hit: number;
  /** 未命中次数 */
  miss: number;
  /** 淘汰次数 */
  evict: number;
  /** 失效次数 */
  invalidate: number;
  /** 跳过次数 */
  skip: number;
}

/** 四类缓存计数增量 */
export interface ChatTurnCacheDelta {
  /** 估算缓存 */
  tokenizer: ChatCacheDelta;
  /** 消息估算缓存 */
  message: ChatCacheDelta;
  /** 稳定前缀缓存 */
  stablePrefix: ChatCacheDelta;
  /** read_file 文本缓存 */
  readFile: ChatCacheDelta;
}

/** 轮次用量（provider 口径） */
export interface ChatTurnUsageSummary {
  /** 输入 token 数 */
  inputTokens: number;
  /** 输出 token 数 */
  outputTokens: number;
  /** 缓存读 token 数 */
  cacheReadTokens: number;
  /** 缓存写 token 数 */
  cacheWriteTokens: number;
  /** 缓存命中率（cacheRead/input，input 为 0 时 null） */
  hitRate: number | null;
}

/** 轮次汇总 */
export interface ChatTurnLatencySummary {
  /** 会话 id */
  threadId: string;
  /** 轮 id */
  turnId: string;
  /** 模型 id */
  modelId: string;
  /** 厂商标识 */
  vendorId?: string;
  /** 是否命中采样 */
  sampled: boolean;
  /** 轮开始时间（毫秒） */
  startedAt: number;
  /** 轮结束时间（毫秒） */
  endedAt: number;
  /** 轮总耗时（毫秒） */
  durationMs: number;
  /** 首个可见文本 token 延迟（毫秒） */
  ttftMs: number | null;
  /** 流式阶段耗时（毫秒） */
  streamMs: number | null;
  /** 文本增量包数（非 token 数） */
  streamDeltas: number;
  /** 输出 token 数 */
  outputTokens: number;
  /** 输出吞吐（token/秒） */
  tokensPerSecond: number | null;
  /** 阶段记录（按 startedAt 升序，含 unclosed） */
  stages: ChatStageRecord[];
  /** 四类缓存计数增量 */
  cache: ChatTurnCacheDelta;
  /** 用量（provider 口径） */
  usage?: ChatTurnUsageSummary;
  /** 是否存在前缀缓存读取，供 TTFT 分组 */
  cacheHit: boolean;
  /** 轮次结局 */
  outcome: 'completed' | 'failed' | 'aborted';
}

/** 轮次用量输入 */
export interface ChatTurnUsageInput {
  /** 输入 token 数 */
  inputTokens: number;
  /** 输出 token 数 */
  outputTokens: number;
  /** 缓存读 token 数 */
  cacheReadTokens: number;
  /** 缓存写 token 数 */
  cacheWriteTokens?: number;
}

/** 采集器收尾输入 */
export interface ChatTurnFinishInput {
  /** 轮次结局 */
  outcome: 'completed' | 'failed' | 'aborted';
  /** 用量（provider 口径） */
  usage?: ChatTurnUsageInput;
  /** 输出 token 数（usage 缺失时的兜底口径） */
  outputTokens: number;
  /** 流式阶段耗时（毫秒），缺省按 stream 阶段记录推导 */
  streamMs?: number;
}

/** 单轮采集器 */
export interface TurnLatencyCollector {
  /** 轮 id */
  readonly turnId: string;
  /** 开阶段 span：内部 beginRuntimeSpan(`chat.latency.${name}`)，永不抛 */
  stage(name: string, tags?: Record<string, ChatStageTagValue>): ChatStageHandle;
  /** 同步包裹（异常仍向上抛，只补 outcome） */
  wrap<T>(name: string, fn: () => T, tags?: Record<string, ChatStageTagValue>): T;
  /** 异步包裹（异常仍向上抛，只补 outcome） */
  wrapAsync<T>(
    name: string,
    fn: () => Promise<T>,
    tags?: Record<string, ChatStageTagValue>,
  ): Promise<T>;
  /** 缓存快照打点：记录轮首 delta 基线（读内存计数器，零 IO） */
  markCacheBaseline(): void;
  /** 记录 TTFT（仅首个 text-delta 生效） */
  markFirstToken(kind: 'text-delta' | 'tool-call' | 'think' | 'error'): void;
  /** 流式增量计数（每个 text-delta +1） */
  countDelta(): void;
  /** 收尾：发 `chat.turn.latency` 并写入 per-thread 最近 20 轮环形缓存（幂等） */
  finish(input: ChatTurnFinishInput): ChatTurnLatencySummary | null;
}

/** 采集器构造输入 */
export interface CreateTurnLatencyCollectorInput {
  /** 会话 id */
  threadId: string;
  /** 模型 id */
  modelId: string;
  /** 厂商标识 */
  vendorId?: string;
  /** 时钟（毫秒，可注入） */
  now?: () => number;
  /** 随机源（采样判定，可注入） */
  random?: () => number;
}

/** span 名前缀，避免与既有 chat.turn/chat.step 冲突 */
export const CHAT_LATENCY_SPAN_PREFIX = 'chat.latency.';
/** 轮次汇总事件名 */
export const CHAT_TURN_LATENCY_EVENT = 'chat.turn.latency';
/** 开启开关环境变量名 */
export const CHAT_LATENCY_TRACE_ENV = 'YUNA_CHAT_LATENCY_TRACE';
/** 采样率环境变量名 */
export const CHAT_LATENCY_SAMPLE_ENV = 'YUNA_CHAT_LATENCY_SAMPLE';
/** 每会话保留轮次上限 */
export const CHAT_LATENCY_RECENT_LIMIT = 20;
/** 错误摘要上限（字符） */
export const CHAT_LATENCY_ERROR_MAX_CHARS = 200;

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
function debugDegrade(scene: string, error: unknown): void {
  try {
    aiLogger.debug(`[chatLatencyTrace] ${scene} 降级`, error);
  } catch {
    // 日志失败不影响主链路
  }
}

/** 空单类增量 */
function emptyDelta(): ChatCacheDelta {
  return { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0 };
}

/** 空四类快照 */
function emptySnapshot(): ChatTurnCacheDelta {
  return { tokenizer: emptyDelta(), message: emptyDelta(), stablePrefix: emptyDelta(), readFile: emptyDelta() };
}

/** 读取四类缓存计数快照；读取器异常或未注册按全 0 处理 */
function readCacheSnapshot(): ChatTurnCacheDelta {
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
function diffDelta(after: ChatCacheDelta, before: ChatCacheDelta): ChatCacheDelta {
  return {
    hit: Math.max(0, after.hit - before.hit),
    miss: Math.max(0, after.miss - before.miss),
    evict: Math.max(0, after.evict - before.evict),
    invalidate: Math.max(0, after.invalidate - before.invalidate),
    skip: Math.max(0, after.skip - before.skip),
  };
}

/** 四类快照求差 */
function diffSnapshot(after: ChatTurnCacheDelta, before: ChatTurnCacheDelta): ChatTurnCacheDelta {
  return {
    tokenizer: diffDelta(after.tokenizer, before.tokenizer),
    message: diffDelta(after.message, before.message),
    stablePrefix: diffDelta(after.stablePrefix, before.stablePrefix),
    readFile: diffDelta(after.readFile, before.readFile),
  };
}

/** 错误摘要：折叠空白并截断到 200 字符，只取消息本体 */
function summarizeError(error: unknown): string {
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
function safeNow(now: () => number): number {
  try {
    const value = now();
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

/** 定点取整（仅供吞吐与命中率） */
function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 归一化用量并计算命中率 */
function normalizeUsage(usage: ChatTurnUsageInput): ChatTurnUsageSummary {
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
function noopHandle(name: string): ChatStageHandle {
  return { name, end: () => undefined, fail: () => undefined };
}

/** 分配轮 id */
function nextTurnId(startedAt: number): string {
  turnSequence += 1;
  return `turn_${startedAt.toString(36)}_${turnSequence.toString(36)}`;
}

/** 写入 per-thread 环形缓存（上限 20） */
function pushRecent(summary: ChatTurnLatencySummary): void {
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
interface StageEntry {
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

  /** 把条目物化为阶段记录（未闭合用收尾时刻补齐） */
  const toRecord = (entry: StageEntry, fallbackEndedAt: number): ChatStageRecord => {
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
      firstRecord = toRecord(entry, entry.endedAt);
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
          .map((entry) => toRecord(entry, endedAt))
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
