/**
 * 成本归因
 *
 * 口径：
 * - 按维度（模型 / 会话 / 用途）累加用量与成本；
 * - 成本 = 输入 × 输入单价 + 输出 × 输出单价 + 缓存读/写 × 各自单价（单价按模型登记，缺省 0）；
 * - 提供解析器时优先采用（如定价目录的去重输入口径），未给出回落内置算法；
 * - 归因总和必须等于总量（一致性可校验），不一致时如实报告差额。
 */

import { uncachedInputTokens } from '../../../../../shared/ide/tokenUsage';

/** 用量样本 */
export interface CostUsageSample {
  /** 模型 id */
  modelId: string;
  /** 会话/线程 id（可选） */
  threadId?: string;
  /** 用途（可选） */
  purpose?: string;
  /** 输入 token */
  inputTokens?: number;
  /** 输出 token */
  outputTokens?: number;
  /** 缓存读取 token（可选） */
  cacheReadTokens?: number;
  /** 缓存写入 token（可选，缺省按 0 计） */
  cacheWriteTokens?: number;
  /** 失败时的 provider 错误消息（可选；不参与金额计算） */
  errorMessage?: string;
  /** 失败时的 provider HTTP 状态码（可选；不参与金额计算） */
  errorStatus?: number;
  /** 失败时的 provider 错误码（可选；不参与金额计算） */
  errorCode?: string;
}

/** 单价（每 100 万 token 的金额） */
export interface ModelPrice {
  /** 输入单价 */
  inputPerMillion: number;
  /** 输出单价 */
  outputPerMillion: number;
  /** 缓存读取单价（可选，缺省同输入） */
  cacheReadPerMillion?: number;
  /** 缓存写入单价（可选，缺省按 0 计，与既有口径一致） */
  cacheWritePerMillion?: number;
}

/** 归因条目 */
export interface CostAttributionEntry {
  /** 维度键 */
  key: string;
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
  /** 金额（缺价样本按 0 计，不混入已知价合计） */
  cost: number;
  /** 已定价请求数（命中单价表或解析器；显式 0 价仍计入） */
  pricedRequests: number;
  /** 缺价请求数（未知价，不得当作免费） */
  unpricedRequests: number;
}

/** 归因结论 */
export interface CostAttributionResult {
  /** 总量（token 与金额） */
  total: CostAttributionEntry;
  /** 按模型归因 */
  byModel: CostAttributionEntry[];
  /** 按会话归因 */
  byThread: CostAttributionEntry[];
  /** 按用途归因 */
  byPurpose: CostAttributionEntry[];
  /** 一致性校验（各维度金额合计与总量差额） */
  consistency: {
    /** 是否一致 */
    ok: boolean;
    /** 模型维度差额 */
    modelDelta: number;
    /** 会话维度差额 */
    threadDelta: number;
    /** 用途维度差额 */
    purposeDelta: number;
  };
}

/** 计算单条样本金额 */
function costOf(sample: CostUsageSample, price: ModelPrice | undefined): number {
  if (!price) {
    return 0;
  }
  // info inputTokens 为含缓存的总 prompt，输入腿只按真实未缓存输入计价，避免缓存命中重复计费
  const input = uncachedInputTokens(
    sample.inputTokens,
    sample.cacheReadTokens,
    sample.cacheWriteTokens,
  );
  const output = Math.max(0, sample.outputTokens ?? 0);
  const cacheRead = Math.max(0, sample.cacheReadTokens ?? 0);
  const cacheWrite = Math.max(0, sample.cacheWriteTokens ?? 0);
  const cachePrice = price.cacheReadPerMillion ?? price.inputPerMillion;
  // info 缓存写单价缺省按 0 计（与既有口径一致），显式登记时才计价
  const cacheWritePrice = price.cacheWritePerMillion ?? 0;
  return (
    (input * price.inputPerMillion +
      output * price.outputPerMillion +
      cacheRead * cachePrice +
      cacheWrite * cacheWritePrice) /
    1_000_000
  );
}

/** 成本归因选项（可选解析器：目录命中时按目录口径计价） */
export interface CostAttributionOptions {
  /** 单条样本成本解析器（返回 undefined 时回落内置算法） */
  costResolver?: (sample: CostUsageSample) => number | undefined;
}

/** 桶初始化字段 */
function emptyEntry(key: string): CostAttributionEntry {
  return {
    key,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cost: 0,
    pricedRequests: 0,
    unpricedRequests: 0,
  };
}

/** 累加到桶 */
function accumulate(
  buckets: Map<string, CostAttributionEntry>,
  key: string,
  sample: CostUsageSample,
  cost: number,
  priced: boolean,
): void {
  const entry = buckets.get(key) ?? emptyEntry(key);
  entry.inputTokens += Math.max(0, sample.inputTokens ?? 0);
  entry.outputTokens += Math.max(0, sample.outputTokens ?? 0);
  entry.cacheReadTokens += Math.max(0, sample.cacheReadTokens ?? 0);
  entry.cacheWriteTokens += Math.max(0, sample.cacheWriteTokens ?? 0);
  entry.cost += cost;
  // info 缺价与已定价分开计数，聚合时不知道价当作免费
  if (priced) {
    entry.pricedRequests += 1;
  } else {
    entry.unpricedRequests += 1;
  }
  buckets.set(key, entry);
}

/** 桶 → 数组（按金额降序） */
function toSorted(buckets: Map<string, CostAttributionEntry>): CostAttributionEntry[] {
  return [...buckets.values()].sort((left, right) => right.cost - left.cost);
}

/**
 * 计算成本归因
 *
 * @param samples 用量样本
 * @param prices 模型单价表
 * @param options 可选配置（成本解析器）
 * @returns 归因结论（含一致性校验）
 */
export function attributeCosts(
  samples: readonly CostUsageSample[],
  prices: Readonly<Record<string, ModelPrice>>,
  options?: CostAttributionOptions,
): CostAttributionResult {
  const total: CostAttributionEntry = emptyEntry('total');
  const byModel = new Map<string, CostAttributionEntry>();
  const byThread = new Map<string, CostAttributionEntry>();
  const byPurpose = new Map<string, CostAttributionEntry>();

  for (const sample of samples) {
    // info 解析器优先（目录口径），未给出时按单价表内置算法；两者皆无则视为缺价
    const resolved = options?.costResolver?.(sample);
    const resolvedCost =
      typeof resolved === 'number' && Number.isFinite(resolved) ? resolved : undefined;
    const price = prices[sample.modelId];
    const priced = resolvedCost !== undefined || price !== undefined;
    const cost = resolvedCost !== undefined ? resolvedCost : costOf(sample, price);
    total.inputTokens += Math.max(0, sample.inputTokens ?? 0);
    total.outputTokens += Math.max(0, sample.outputTokens ?? 0);
    total.cacheReadTokens += Math.max(0, sample.cacheReadTokens ?? 0);
    total.cacheWriteTokens += Math.max(0, sample.cacheWriteTokens ?? 0);
    total.cost += cost;
    if (priced) {
      total.pricedRequests += 1;
    } else {
      total.unpricedRequests += 1;
    }
    accumulate(byModel, sample.modelId, sample, cost, priced);
    accumulate(byThread, sample.threadId ?? '(unknown)', sample, cost, priced);
    accumulate(byPurpose, sample.purpose ?? '(unspecified)', sample, cost, priced);
  }

  const models = toSorted(byModel);
  const threads = toSorted(byThread);
  const purposes = toSorted(byPurpose);
  /** 金额合计 */
  const sum = (entries: readonly CostAttributionEntry[]): number =>
    entries.reduce((acc, entry) => acc + entry.cost, 0);
  const modelDelta = total.cost - sum(models);
  const threadDelta = total.cost - sum(threads);
  const purposeDelta = total.cost - sum(purposes);
  /** 判定差额是否可忽略（浮点容差） */
  const negligible = (delta: number): boolean => Math.abs(delta) < 1e-9;

  return {
    total,
    byModel: models,
    byThread: threads,
    byPurpose: purposes,
    consistency: {
      ok: negligible(modelDelta) && negligible(threadDelta) && negligible(purposeDelta),
      modelDelta,
      threadDelta,
      purposeDelta,
    },
  };
}
