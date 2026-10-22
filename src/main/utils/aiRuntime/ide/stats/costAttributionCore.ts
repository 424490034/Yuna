/**
 * 成本归因
 *
 * 口径：
 * - 按维度（模型 / 会话 / 用途）累加用量与成本；
 * - 成本 = 输入 token × 单价 + 输出 token × 单价（单价按模型登记，缺省 0）；
 * - 归因总和必须等于总量（一致性可校验），不一致时如实报告差额。
 */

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
}

/** 单价（每 100 万 token 的金额） */
export interface ModelPrice {
  /** 输入单价 */
  inputPerMillion: number;
  /** 输出单价 */
  outputPerMillion: number;
  /** 缓存读取单价（可选，缺省同输入） */
  cacheReadPerMillion?: number;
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
  /** 金额 */
  cost: number;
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
  const input = Math.max(0, sample.inputTokens ?? 0);
  const output = Math.max(0, sample.outputTokens ?? 0);
  const cacheRead = Math.max(0, sample.cacheReadTokens ?? 0);
  const cachePrice = price.cacheReadPerMillion ?? price.inputPerMillion;
  return (input * price.inputPerMillion + output * price.outputPerMillion + cacheRead * cachePrice) / 1_000_000;
}

/** 累加到桶 */
function accumulate(
  buckets: Map<string, CostAttributionEntry>,
  key: string,
  sample: CostUsageSample,
  cost: number,
): void {
  const entry = buckets.get(key) ?? {
    key,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cost: 0,
  };
  entry.inputTokens += Math.max(0, sample.inputTokens ?? 0);
  entry.outputTokens += Math.max(0, sample.outputTokens ?? 0);
  entry.cacheReadTokens += Math.max(0, sample.cacheReadTokens ?? 0);
  entry.cost += cost;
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
 * @returns 归因结论（含一致性校验）
 */
export function attributeCosts(
  samples: readonly CostUsageSample[],
  prices: Readonly<Record<string, ModelPrice>>,
): CostAttributionResult {
  const total: CostAttributionEntry = {
    key: 'total',
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cost: 0,
  };
  const byModel = new Map<string, CostAttributionEntry>();
  const byThread = new Map<string, CostAttributionEntry>();
  const byPurpose = new Map<string, CostAttributionEntry>();

  for (const sample of samples) {
    const cost = costOf(sample, prices[sample.modelId]);
    total.inputTokens += Math.max(0, sample.inputTokens ?? 0);
    total.outputTokens += Math.max(0, sample.outputTokens ?? 0);
    total.cacheReadTokens += Math.max(0, sample.cacheReadTokens ?? 0);
    total.cost += cost;
    accumulate(byModel, sample.modelId, sample, cost);
    accumulate(byThread, sample.threadId ?? '(unknown)', sample, cost);
    accumulate(byPurpose, sample.purpose ?? '(unspecified)', sample, cost);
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
