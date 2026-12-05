/**
 * usageRollupCore — 用量小时 rollup 观测口径（洋葱圈纯函数）
 * 指标口径：TTFT 均值、cache rate = cacheRead/(input+cacheRead)、
 * cache savings = (未缓存 prompt 成本 − 实际 prompt 成本)/未缓存 prompt 成本、
 * 错误率、平均延迟、输出速度。
 * 读取一致性：范围读 = 范围内「干净 rollup 小时」∪「脏小时原始行」∪「范围起点残小时原始行」；
 * 脏小时过多（> EXACT_DIRTY_LIMIT）时降级为读陈旧 rollup 行，保证查询不退化。
 */

import { normalizeAgentType, type AgentType } from './usageEventClassCore';

/** 一小时毫秒数 */
export const HOUR_MS = 60 * 60 * 1000;

/** rollup 版本（口径变化时递增，强制重建） */
export const USAGE_ROLLUP_VERSION = '1';

/** 脏小时数上限：超过则范围读不再回扫原始行 */
export const EXACT_DIRTY_LIMIT = 96;

/** 单小时聚合事实（可加和） */
export interface UsageFacts {
  requests: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  /** 全部请求总成本 */
  costTotal: number;
  /** 未缓存口径的 prompt 成本（用于 cache savings） */
  noCacheInputCost: number;
  /** 实际 prompt 成本（含缓存读写） */
  cachedPromptCost: number;
  ttftSum: number;
  ttftN: number;
  durationSum: number;
  durationN: number;
  tpsSum: number;
  tpsN: number;
  /** AI credits 纳额度合计（NULL=未知，不等同于 0） */
  aiuNano: number | null;
}

/** 空事实 */
export const EMPTY_USAGE_FACTS: UsageFacts = {
  requests: 0,
  failed: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  totalTokens: 0,
  costTotal: 0,
  noCacheInputCost: 0,
  cachedPromptCost: 0,
  ttftSum: 0,
  ttftN: 0,
  durationSum: 0,
  durationN: 0,
  tpsSum: 0,
  tpsN: 0,
  aiuNano: null,
};

/** 合并两个 AI credits 合计（null 视为未知/无数值，不与已知值混算） */
function addAiuNano(
  left: number | null | undefined,
  right: number | null | undefined,
): number | null {
  const a = typeof left === 'number' ? left : null;
  const b = typeof right === 'number' ? right : null;
  if (a === null) {
    return b;
  }
  if (b === null) {
    return a;
  }
  return a + b;
}

/** 可加和事实相加 */
export function addUsageFacts(a: UsageFacts, b: UsageFacts): UsageFacts {
  return {
    requests: a.requests + b.requests,
    failed: a.failed + b.failed,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    costTotal: a.costTotal + b.costTotal,
    noCacheInputCost: a.noCacheInputCost + b.noCacheInputCost,
    cachedPromptCost: a.cachedPromptCost + b.cachedPromptCost,
    ttftSum: a.ttftSum + b.ttftSum,
    ttftN: a.ttftN + b.ttftN,
    durationSum: a.durationSum + b.durationSum,
    durationN: a.durationN + b.durationN,
    tpsSum: a.tpsSum + b.tpsSum,
    tpsN: a.tpsN + b.tpsN,
    aiuNano: addAiuNano(a.aiuNano, b.aiuNano),
  };
}

/** 时间戳 → 小时桶起点 */
export function hourBucketOf(timestampMs: number, hourMs: number = HOUR_MS): number {
  return Math.floor(timestampMs / hourMs) * hourMs;
}

/** 单条用量事件（可选字段缺失时不计入对应分母） */
export interface UsageEventFacts {
  at: number;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  total?: number;
  failed?: boolean;
  ttftMs?: number;
  durationMs?: number;
  costTotal?: number;
  noCacheInputCost?: number;
  cachedPromptCost?: number;
  /** AI credits 纳额度（缺失/非法=未知，显式 0 有效） */
  aiuNano?: number;
  /** 代理来源维度（缺省按主代理归集） */
  agentType?: AgentType;
}

/** AI credits 是否为有效上报值（非负有限数） */
function isValidAiuNano(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** 单事件 → 事实（未知字段按 0；分母按字段是否有效计数） */
export function eventToUsageFacts(event: UsageEventFacts): UsageFacts {
  const input = event.input ?? 0;
  const output = event.output ?? 0;
  const cacheRead = event.cacheRead ?? 0;
  const cacheWrite = event.cacheWrite ?? 0;
  // info AI SDK input 含缓存 token；只有非包含口径时才把缓存量补进总量，避免重复累计
  const cachedTokens = Math.max(0, cacheRead) + Math.max(0, cacheWrite);
  const totalTokens = event.total ?? input + output + (input >= cachedTokens ? 0 : cachedTokens);
  const ttft = event.ttftMs;
  const duration = event.durationMs;
  return {
    ...EMPTY_USAGE_FACTS,
    requests: 1,
    failed: event.failed ? 1 : 0,
    inputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    totalTokens,
    costTotal: event.costTotal ?? 0,
    noCacheInputCost: event.noCacheInputCost ?? 0,
    cachedPromptCost: event.cachedPromptCost ?? 0,
    // info 缺失/非法一律未知（null），不得降级为 0
    aiuNano: isValidAiuNano(event.aiuNano) ? event.aiuNano : null,
    ttftSum: typeof ttft === 'number' && ttft > 0 ? ttft : 0,
    ttftN: typeof ttft === 'number' && ttft > 0 ? 1 : 0,
    durationSum: typeof duration === 'number' && duration > 0 ? duration : 0,
    durationN: typeof duration === 'number' && duration > 0 ? 1 : 0,
    tpsSum:
      typeof duration === 'number' && duration > 0
        ? (output * 1000) / duration
        : 0,
    tpsN: typeof duration === 'number' && duration > 0 ? 1 : 0,
  };
}

/**
 * 事件流 → 小时 rollup（按小时桶可加和累加）
 */
export function buildUsageRollup(
  events: readonly UsageEventFacts[],
  hourMs: number = HOUR_MS,
): Map<number, UsageFacts> {
  const buckets = new Map<number, UsageFacts>();
  for (const event of events) {
    const bucket = hourBucketOf(event.at, hourMs);
    const prev = buckets.get(bucket) ?? EMPTY_USAGE_FACTS;
    buckets.set(bucket, addUsageFacts(prev, eventToUsageFacts(event)));
  }
  return buckets;
}

/**
 * 事件流 → 按代理来源聚合事实（缺省来源归入主代理）
 *
 * @param events rollup 事件事实
 * @returns 代理来源 → 可加和事实
 */
export function buildUsageFactsByAgentType(
  events: readonly UsageEventFacts[],
): Map<AgentType, UsageFacts> {
  const buckets = new Map<AgentType, UsageFacts>();
  for (const event of events) {
    // info 缺省来源沿用主代理口径；脏值/未知统一归入 unknown，避免污染已知类型
    const agentType = event.agentType === undefined ? 'main' : normalizeAgentType(event.agentType);
    const prev = buckets.get(agentType) ?? EMPTY_USAGE_FACTS;
    buckets.set(agentType, addUsageFacts(prev, eventToUsageFacts(event)));
  }
  return buckets;
}

/** 派生指标（分母缺失时为 null，前端展示 N/A） */
export interface UsageMetrics {
  /** 输出速度（token/秒） */
  tokensPerSecond: number | null;
  /** 缓存命中率（%） */
  cacheRate: number | null;
  /** 缓存节省（%）（无成本数据时为 null） */
  cacheSavings: number | null;
  /** 错误率（%） */
  errorRate: number | null;
  /** 平均延迟（毫秒） */
  avgLatencyMs: number | null;
  /** 平均首 token 时间（毫秒） */
  avgTtftMs: number | null;
}

/** 事实 → 派生指标（口径与统计面板一致） */
export function computeUsageMetrics(facts: UsageFacts): UsageMetrics {
  const s = safeDivide;
  // info AI SDK inputTokens 已是请求总量（含 cacheRead），分母不再叠加 cacheRead（防刷新率被低估）
  const totalPrompt = facts.inputTokens;
  return {
    tokensPerSecond:
      facts.tpsN > 0
        ? s(facts.tpsSum, facts.tpsN)
        : facts.durationN > 0
          ? s(facts.outputTokens * 1000, facts.durationSum)
          : null,
    cacheRate: totalPrompt > 0 ? s(facts.cacheReadTokens * 100, totalPrompt) : null,
    cacheSavings:
      facts.noCacheInputCost > 0
        ? s((facts.noCacheInputCost - facts.cachedPromptCost) * 100, facts.noCacheInputCost)
        : null,
    errorRate: facts.requests > 0 ? s(facts.failed * 100, facts.requests) : null,
    avgLatencyMs: facts.durationN > 0 ? s(facts.durationSum, facts.durationN) : null,
    avgTtftMs: facts.ttftN > 0 ? s(facts.ttftSum, facts.ttftN) : null,
  };
}

/** 安全除法（分母 0 或非有限返回 null） */
function safeDivide(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  return numerator / denominator;
}

/** 范围读入参 */
export interface RollupRangeInput {
  /** 干净小时 rollup 行 */
  rollup: ReadonlyMap<number, UsageFacts>;
  /** 脏小时集合（由写入侧标记） */
  dirtyHours: readonly number[];
  /** 原始事件按小时聚合（仅用于脏小时与残小时回扫） */
  raw: ReadonlyMap<number, UsageFacts>;
  /** 范围起点（毫秒，含） */
  fromMs: number;
  /** 范围终点（毫秒，含） */
  toMs: number;
}

/**
 * 范围事实读：干净 rollup 小时 ∪ 脏小时原始行 ∪ 起点残小时原始行
 * 脏小时数超过 EXACT_DIRTY_LIMIT 时只读 rollup（陈旧但在，避免全量回扫）
 */
export function readUsageFactsRange(input: RollupRangeInput): UsageFacts {
  const fromBucket = hourBucketOf(input.fromMs);
  const toBucket = hourBucketOf(input.toMs);
  const dirty = new Set(input.dirtyHours.filter((hour) => hour >= fromBucket && hour <= toBucket));
  const exact = dirty.size <= EXACT_DIRTY_LIMIT;
  const partialStart = input.fromMs > fromBucket;
  let facts = EMPTY_USAGE_FACTS;
  for (const [bucket, value] of input.rollup) {
    if (bucket < fromBucket || bucket > toBucket) {
      continue;
    }
    // info 脏小时与起点残小时统一用原始行替换，避免 rollup 与原始行重复累加
    if (exact && (dirty.has(bucket) || (partialStart && bucket === fromBucket))) {
      continue;
    }
    facts = addUsageFacts(facts, value);
  }
  if (!exact) {
    return facts;
  }
  // info 起点残小时：该小时可能已有部分数据被 rollup 记录，脏标记未必覆盖，统一用原始行替换
  for (const bucket of new Set([...dirty, ...(partialStart ? [fromBucket] : [])])) {
    const raw = input.raw.get(bucket);
    if (raw) {
      facts = addUsageFacts(facts, raw);
    }
  }
  return facts;
}
