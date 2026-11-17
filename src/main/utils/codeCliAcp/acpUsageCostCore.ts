// info ACP 用量/成本纯核心：累计快照解析、增量记账、子代理树过滤与父子成本重合去重
// info 口径：CLI 上报的 usage_update 为会话累计值；账本只记增量，同快照/重放不重复入账

/** ACP 用量快照（归一后的会话累计值） */
export interface AcpUsageSnapshot {
  // info 上下文已用 token（沿用 used/total 简形状）
  contextUsed?: number;
  // info 上下文窗口 token
  contextWindow?: number;
  // info 累计输入 token
  inputTokens: number;
  // info 累计输出 token
  outputTokens: number;
  // info 累计缓存读取 token
  cacheReadTokens: number;
  // info 累计缓存写入 token
  cacheWriteTokens: number;
  // info 累计总 token（CLI 自带口径时保留）
  totalTokens?: number;
  // info 累计成本金额（CLI 上报）
  costAmount?: number;
  // info 成本币种
  costCurrency?: string;
  // info 快照时刻（epoch ms）
  updatedAt: number;
}

/** 用量增量 */
export interface AcpUsageDelta {
  // info 增量输入 token
  inputTokens: number;
  // info 增量输出 token
  outputTokens: number;
  // info 增量缓存读 token
  cacheReadTokens: number;
  // info 增量缓存写 token
  cacheWriteTokens: number;
  // info 增量成本金额
  costAmount?: number;
  // info 成本币种
  costCurrency?: string;
}

/** 子代理用量事件（成本已由调用方按价目算好） */
export interface AcpSubagentUsageEvent {
  // info 事件/会话 id（去重与树结构键）
  id: string;
  // info 父会话 id
  parentId?: string;
  // info 会话角色（main/advisor/subagent 等）
  kind?: string;
  // info 发生时刻
  at: number;
  // info 模型 id
  modelId: string;
  // info 输入 token
  inputTokens: number;
  // info 输出 token
  outputTokens: number;
  // info 缓存读 token
  cacheReadTokens: number;
  // info 缓存写 token
  cacheWriteTokens: number;
  // info 该事件成本
  cost: number;
  // info 逻辑用量去重键
  usageKey?: string;
  // info 用途（subagent=真实子代理轮；其余视为父会话轮）
  purpose?: string;
}

/** 子代理统计结论 */
export interface AcpSubagentSpendResult {
  // info 唯一子代理事件（已过滤主会话/顾问并去重）
  entries: AcpSubagentUsageEvent[];
  // info 子代理树成本
  treeCost: number;
  // info 与父会话轮重合的成本（父报告已包含）
  overlapCost: number;
}

/** 父子成本合并结论 */
export interface AcpSessionTreeCost {
  // info 合并后总成本
  total: number;
  // info 父会话自身成本（扣除重合部分）
  own: number;
  // info 子代理树成本（不低于重合部分）
  tree: number;
  // info 重合成本
  overlap: number;
}

// info 读取有限非负数值（非法回落 undefined）
function readNumber(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
}

// info 读取成本对象（金额与币种必须同时合法）
function readCost(raw: unknown): { amount: number; currency: string } | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const cost = raw as { amount?: unknown; currency?: unknown };
  const amount = typeof cost.amount === 'number' && Number.isFinite(cost.amount) && cost.amount >= 0 ? cost.amount : undefined;
  const currency = typeof cost.currency === 'string' && cost.currency.trim() ? cost.currency.trim().toUpperCase() : undefined;
  return amount !== undefined && currency ? { amount, currency } : undefined;
}

/**
 * 归一 ACP usage 快照
 * @param raw 归一事件里的 usage 对象（兼容简/富形状）
 * @param now 快照时刻
 * @returns 用量快照；无任何有效字段时返回 null
 */
export function normalizeAcpUsageSnapshot(raw: unknown, now: number): AcpUsageSnapshot | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const input = raw as Record<string, unknown>;
  const contextUsed = readNumber(input.used) ?? readNumber(input.totalTokens);
  const contextWindow = readNumber(input.size) ?? readNumber(input.total);
  const inputTokens = readNumber(input.inputTokens);
  const outputTokens = readNumber(input.outputTokens);
  const cacheReadTokens = readNumber(input.cacheReadTokens) ?? readNumber(input.cachedReadTokens);
  const cacheWriteTokens = readNumber(input.cacheWriteTokens) ?? readNumber(input.cachedWriteTokens);
  const totalTokens = readNumber(input.totalTokens);
  const cost = readCost(input.cost);
  // info 仅成本但无任何 token/上下文：仍保留成本（成本归因可回读）
  if (
    contextUsed === undefined &&
    contextWindow === undefined &&
    inputTokens === undefined &&
    outputTokens === undefined &&
    cacheReadTokens === undefined &&
    cacheWriteTokens === undefined &&
    totalTokens === undefined &&
    cost === undefined
  ) {
    return null;
  }
  return {
    ...(contextUsed !== undefined ? { contextUsed } : {}),
    ...(contextWindow !== undefined ? { contextWindow } : {}),
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    cacheReadTokens: cacheReadTokens ?? 0,
    cacheWriteTokens: cacheWriteTokens ?? 0,
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(cost ? { costAmount: cost.amount, costCurrency: cost.currency } : {}),
    updatedAt: now,
  };
}

// info 累计值增量：回落视为会话重置，回落值整体入账
function deltaOf(prev: number, next: number): number {
  return next >= prev ? next - prev : next;
}

/**
 * 计算两个累计快照的增量
 * @param prev 上次快照（缺省视为首份）
 * @param next 最新快照
 * @returns 增量；无任何变化（同快照重放）返回 null
 */
export function diffAcpUsage(
  prev: AcpUsageSnapshot | null,
  next: AcpUsageSnapshot,
): AcpUsageDelta | null {
  const inputTokens = prev ? deltaOf(prev.inputTokens, next.inputTokens) : next.inputTokens;
  const outputTokens = prev ? deltaOf(prev.outputTokens, next.outputTokens) : next.outputTokens;
  const cacheReadTokens = prev ? deltaOf(prev.cacheReadTokens, next.cacheReadTokens) : next.cacheReadTokens;
  const cacheWriteTokens = prev ? deltaOf(prev.cacheWriteTokens, next.cacheWriteTokens) : next.cacheWriteTokens;
  // info 成本币种变化时不做跨币种相减：按新快照整体入账
  const sameCurrency = !prev || !prev.costCurrency || !next.costCurrency || prev.costCurrency === next.costCurrency;
  let costAmount: number | undefined;
  if (next.costAmount !== undefined) {
    costAmount =
      prev && prev.costAmount !== undefined && sameCurrency
        ? Math.max(0, Number((next.costAmount - prev.costAmount).toFixed(6)))
        : next.costAmount;
  }
  const tokensChanged =
    inputTokens > 0 || outputTokens > 0 || cacheReadTokens > 0 || cacheWriteTokens > 0;
  const costChanged = costAmount !== undefined && costAmount > 0;
  if (!tokensChanged && !costChanged) {
    return null;
  }
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    ...(costChanged && costAmount !== undefined ? { costAmount } : {}),
    ...(costChanged && next.costCurrency ? { costCurrency: next.costCurrency } : {}),
  };
}

/**
 * 生成累计快照去重键（同快照重放/重启回放只入账一次）
 * @param threadId 会话线程 id
 * @param snapshot 累计快照
 * @returns 逻辑用量键
 */
export function resolveAcpUsageKey(threadId: string, snapshot: AcpUsageSnapshot): string {
  const cost = snapshot.costAmount ?? 0;
  return [
    'acp-usage',
    threadId,
    snapshot.inputTokens,
    snapshot.outputTokens,
    snapshot.cacheReadTokens,
    snapshot.cacheWriteTokens,
    cost,
    snapshot.costCurrency ?? '',
  ].join(':');
}

// info 事件签名（无 usageKey 时的去重依据）
function signatureOf(event: AcpSubagentUsageEvent): string {
  return [
    event.at,
    event.modelId,
    event.inputTokens,
    event.outputTokens,
    event.cacheReadTokens,
    event.cacheWriteTokens,
  ].join(':');
}

/**
 * 统计真实子代理树成本并识别与父会话轮的重合部分
 *
 * 口径：
 * - 主会话（kind=main）与其直属顾问（advisor.parent=main）不计入树；
 * - 同 usageKey 或同签名重复上报只计一次；
 * - 子代理事件与同签名父会话轮重合时记入 overlapCost，供父报告扣除。
 *
 * @param events 用量事件（含父会话轮与子代理轮）
 * @returns 去重后的子代理事件、树成本与重合成本
 */
export function analyzeAcpSubagentSpend(
  events: readonly AcpSubagentUsageEvent[],
): AcpSubagentSpendResult {
  const mainIds = new Set<string>();
  for (const event of events) {
    if (event.kind === 'main') {
      mainIds.add(event.id);
    }
  }
  const parentSignatures = new Set<string>();
  for (const event of events) {
    if (event.purpose !== 'subagent') {
      parentSignatures.add(signatureOf(event));
    }
  }
  const seen = new Set<string>();
  const entries: AcpSubagentUsageEvent[] = [];
  let overlapCost = 0;
  for (const event of events) {
    if (event.purpose !== 'subagent' && event.kind !== 'subagent') {
      continue;
    }
    if (event.kind === 'main' || mainIds.has(event.id)) {
      continue;
    }
    if (event.kind === 'advisor' && (!event.parentId || mainIds.has(event.parentId))) {
      continue;
    }
    const signature = signatureOf(event);
    const key = event.usageKey?.trim();
    // info 同 usageKey 或同签名均视为同一笔逻辑用量（重放/补账只计一次）
    if ((key && seen.has(`key:${key}`)) || seen.has(`sig:${signature}`)) {
      continue;
    }
    if (key) {
      seen.add(`key:${key}`);
    }
    seen.add(`sig:${signature}`);
    entries.push(event);
    if (parentSignatures.has(signatureOf(event))) {
      overlapCost += Math.max(0, event.cost);
    }
  }
  const treeCost = entries.reduce((sum, entry) => sum + Math.max(0, entry.cost), 0);
  return { entries, treeCost, overlapCost };
}

/**
 * 合并父会话成本与子代理树成本（重合部分只计一次）
 *
 * 父报告可能已含阻塞子代理成本：先扣除重合部分；树成本以重合为下限，
 * 保证既不重复计费，也不低于父报告已声明的子代理成本。
 *
 * @param input 父报告成本 / 树成本 / 重合成本
 * @returns 合并结论
 */
export function combineAcpSessionTreeCost(input: {
  reportedCost: number | null;
  treeCost: number;
  overlapCost: number;
}): AcpSessionTreeCost {
  const reported = input.reportedCost !== null && Number.isFinite(input.reportedCost) ? Math.max(0, input.reportedCost) : 0;
  const overlap = Math.max(0, Number.isFinite(input.overlapCost) ? input.overlapCost : 0);
  const treeCost = Math.max(0, Number.isFinite(input.treeCost) ? input.treeCost : 0);
  const own = Math.max(0, reported - overlap);
  const tree = Math.max(treeCost, overlap);
  return { total: own + tree, own, tree, overlap };
}
