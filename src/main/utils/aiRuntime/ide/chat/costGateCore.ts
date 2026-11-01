/**
 * 成本闸纯核心：会话/单日两档美元预算判定 + 轮次计价（X1/X2）
 *
 * 口径：
 * - 两档预算独立判定，任一耗尽即拒付本轮；预算 0=不限，缺省配置恒放行；
 * - 计价复用本仓轮次单价解析链（目录优先、输入去重、缓存读/写独立计价）；
 * - 金额比较统一舍入（4 位小数）：已耗 ≥ 预算即视为耗尽（零剩余视为耗尽）；
 *   外部预算上报仅余量（未裁定形态：无 reset 时间）且无余量时拒付而非放行。
 */

import { attributeCosts, type ModelPrice } from '../stats/costAttributionCore';
import type { PriceResolutionSource } from '../stats/pricingCatalogCore';
import { resolveTurnPrice } from './turnPriceResolution';

/** 两档美元预算（0=不限） */
export interface CostGateBudgets {
  /** 会话档预算（按线程累计） */
  sessionBudgetUsd: number;
  /** 单日档预算（按本地日滚动） */
  dailyBudgetUsd: number;
}

/** 轮次用量（输入为 provider 回报总量，含缓存读/写） */
export interface GateTurnUsage {
  /** 输入 token 总量 */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读 token */
  cacheReadTokens?: number;
  /** 缓存写 token */
  cacheWriteTokens?: number;
}

/** 累计器状态（单日档按日键归属，跨日滚动清零） */
export interface CostGateSpendState {
  /** 会话档已耗（美元） */
  sessionSpentUsd: number;
  /** 单日档已耗（美元） */
  dailySpentUsd: number;
  /** 单日档归属日键 */
  dailyKey: string;
}

/** 拒付结论 */
export interface CostGateRefusal {
  /** 触发档位（external=外部预算上报余量耗尽） */
  scope: 'session' | 'daily' | 'external';
  /** 拒付时已耗（美元） */
  spentUsd: number;
  /** 触发的预算（美元） */
  budgetUsd: number;
  /** 中文可操作提示（与轮前拦截类错误同形态透出） */
  message: string;
}

/** 轮末收口快照（供逐轮观测透出） */
export interface CostGateTurnRecord {
  /** 本轮成本（美元） */
  turnCostUsd: number;
  /** 单价解析来源 */
  priceSource: PriceResolutionSource;
  /** 会话档累计（美元） */
  sessionSpentUsd: number;
  /** 单日档累计（美元） */
  dailySpentUsd: number;
}

/** 美元价目引述（每百万 token 金额；币种缺省视为美元） */
export interface UsdPriceQuote {
  /** 币种（恒为美元） */
  currency: 'usd';
  /** 输入单价 */
  inputPerMillion: number;
  /** 输出单价 */
  outputPerMillion: number;
  /** 缓存读单价 */
  cacheReadPerMillion?: number;
  /** 缓存写单价 */
  cacheWritePerMillion?: number;
}

/** 非负有限数值守卫 */
function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** 金额统一舍入（4 位小数，比较口径防浮点尾差） */
export function roundUsd(value: number): number {
  return Number(value.toFixed(4));
}

/** 金额展示（不足一分且非零显 4 位小数，其余 2 位） */
export function formatUsd(amount: number): string {
  const digits = amount !== 0 && Math.abs(amount) < 0.01 ? 4 : 2;
  return `$${amount.toFixed(digits)}`;
}

/** 本地日键（YYYY-MM-DD；单日档滚动重置依据） */
export function dailyKeyOf(nowMs: number): string {
  const date = new Date(nowMs);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 解析美元价目引述（非法整体拒绝）
 * 口径：币种缺省视为美元（本仓价目登记统一美元口径）；非美元价目无法按美元预算裁定，整体拒绝（金额记 0）
 *
 * @param raw 原始价目条目
 * @returns 合法美元价目或 null
 */
export function parseUsdPriceQuote(raw: unknown): UsdPriceQuote | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const entry = raw as Record<string, unknown>;
  // info 币种缺省视为美元；基础腿与可选缓存腿任一非法即整体拒绝
  const currency = typeof entry.currency === 'string' ? entry.currency.trim().toLowerCase() : 'usd';
  if (currency !== 'usd' || !isNonNegativeFinite(entry.inputPerMillion) || !isNonNegativeFinite(entry.outputPerMillion)) {
    return null;
  }
  const quote: UsdPriceQuote = { currency: 'usd', inputPerMillion: entry.inputPerMillion, outputPerMillion: entry.outputPerMillion };
  for (const leg of ['cacheReadPerMillion', 'cacheWritePerMillion'] as const) {
    const value = entry[leg];
    if (value === undefined) {
      continue;
    }
    if (!isNonNegativeFinite(value)) {
      return null;
    }
    quote[leg] = value;
  }
  return quote;
}

/**
 * 入闸用量提取（收口共用）：总量缺省/全零/非有限返回 null 不入账
 *
 * @param input 入参：provider 总量 / 缓存读腿 / 缓存写腿
 * @returns 入闸用量；无效总量返回 null（不入账，与 usage 缺失口径一致）
 */
export function extractGateUsage(input: {
  total: { inputTokens?: number; outputTokens?: number } | undefined;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}): GateTurnUsage | null {
  const inputTokens = Number(input.total?.inputTokens ?? 0);
  const outputTokens = Number(input.total?.outputTokens ?? 0);
  // info 总量无效（缺省/全零/非有限）不入账：防脏数据虚增累计器
  if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens) || !(inputTokens > 0 || outputTokens > 0)) {
    return null;
  }
  return {
    inputTokens,
    outputTokens,
    ...(input.cacheReadTokens > 0 ? { cacheReadTokens: input.cacheReadTokens } : {}),
    ...(input.cacheWriteTokens > 0 ? { cacheWriteTokens: input.cacheWriteTokens } : {}),
  };
}

/**
 * 按轮次单价解析链计价（目录优先 → 设置回落 → 未知记 0；缓存读/写独立计入）
 * @param input 计价入参：模型 id / 轮次用量 / 设置单价表
 * @returns 本轮成本与单价来源
 */
export function computeTurnCostUsd(input: { modelId: string; usage: GateTurnUsage; prices?: Readonly<Record<string, ModelPrice>> }): { costUsd: number; priceSource: PriceResolutionSource } {
  const resolution = resolveTurnPrice({
    modelId: input.modelId,
    inputTokens: input.usage.inputTokens,
    ...(input.prices !== undefined ? { prices: input.prices } : {}),
  });
  // info 设置回落价目过美元引述校验（负价/非有限拒绝）：预算闸不得因坏价目虚减耗用
  const usable =
    resolution.source === 'settings' && resolution.price && !parseUsdPriceQuote(resolution.price)
      ? null
      : resolution.price;
  if (!usable) {
    return { costUsd: 0, priceSource: resolution.source };
  }
  const attribution = attributeCosts(
    [{ modelId: input.modelId, inputTokens: input.usage.inputTokens, outputTokens: input.usage.outputTokens, cacheReadTokens: input.usage.cacheReadTokens ?? 0, cacheWriteTokens: input.usage.cacheWriteTokens ?? 0 }],
    { [input.modelId]: usable },
    resolution.options,
  );
  return { costUsd: attribution.total.cost, priceSource: resolution.source };
}

/** 拒付结论构造（统一中文可操作文案通道） */
function refusalOf(scope: CostGateRefusal['scope'], spentUsd: number, budgetUsd: number, message: string): CostGateRefusal {
  return { scope, spentUsd, budgetUsd, message };
}

/**
 * 两档预算判定（纯函数）
 *
 * @param input 判定入参：两档预算 / 累计器状态 / 当前时刻 / 外部上报余量（可选）
 * @returns 拒付结论；放行返回 undefined
 */
export function judgeCostGate(input: { budgets: CostGateBudgets; state: CostGateSpendState; nowMs: number; externalRemainingUsd?: number }): CostGateRefusal | undefined {
  // info 外部预算上报优先裁定（未裁定形态：仅余量、无 reset 时间）：无余量即拒付而非放行
  if (input.externalRemainingUsd !== undefined) {
    const remaining = roundUsd(input.externalRemainingUsd);
    if (remaining <= 0) {
      return refusalOf('external', 0, 0, `成本闸拦截：外部预算上报余量为 ${formatUsd(remaining)}，本轮请求未发送。请等待预算窗口重置，或在设置中调整成本闸预算。`);
    }
  }
  // info 会话档：已耗 ≥ 预算即耗尽（零剩余视为耗尽；舍入统一后比较防浮点尾差）
  const sessionBudget = input.budgets.sessionBudgetUsd;
  if (sessionBudget > 0) {
    const sessionSpent = roundUsd(input.state.sessionSpentUsd);
    if (sessionSpent >= roundUsd(sessionBudget)) {
      return refusalOf('session', sessionSpent, sessionBudget, `成本闸拦截：本会话已耗 ${formatUsd(sessionSpent)}，达到会话预算 ${formatUsd(sessionBudget)}，本轮请求未发送。可开启新会话，或在设置中调高/清零（0=不限）会话预算。`);
    }
  }
  // info 单日档：日键翻篇视为未耗（滚动重置），同日已耗 ≥ 预算即耗尽
  const dailyBudget = input.budgets.dailyBudgetUsd;
  if (dailyBudget > 0 && dailyKeyOf(input.nowMs) === input.state.dailyKey) {
    const dailySpent = roundUsd(input.state.dailySpentUsd);
    if (dailySpent >= roundUsd(dailyBudget)) {
      return refusalOf('daily', dailySpent, dailyBudget, `成本闸拦截：今日已耗 ${formatUsd(dailySpent)}，达到单日预算 ${formatUsd(dailyBudget)}，本轮请求未发送。可明日再试，或在设置中调高/清零（0=不限）单日预算。`);
    }
  }
  return undefined;
}

/**
 * 并入一笔成本（纯函数）
 *
 * @param input 入账入参：累计器状态 / 本笔成本 / 当前时刻
 * @returns 新累计器状态（成本 ≤0 时原样返回）
 */
export function recordCostGateSpend(input: { state: CostGateSpendState; costUsd: number; nowMs: number }): CostGateSpendState {
  // info 无成本不入账（与轮次归因零成本口径一致）；跨日键翻篇单日档先归零再入账（滚动重置）
  if (!(input.costUsd > 0)) {
    return input.state;
  }
  const dayKey = dailyKeyOf(input.nowMs);
  const dailySpentUsd = dayKey === input.state.dailyKey ? input.state.dailySpentUsd : 0;
  return {
    sessionSpentUsd: roundUsd(input.state.sessionSpentUsd + input.costUsd),
    dailySpentUsd: roundUsd(dailySpentUsd + input.costUsd),
    dailyKey: dayKey,
  };
}

/** 线程累计条目 */
interface CostGateThreadEntry {
  state: CostGateSpendState;
  lastActiveMs: number;
}

/** 成本闸有态宿主（线程级累计器 + 判定/收口门面） */
export interface CostGateStore {
  /** 轮前判定：返回拒付结论或 undefined（无累计线程恒放行） */
  judge(threadId: string, budgets: CostGateBudgets, nowMs?: number): CostGateRefusal | undefined;
  /** 轮末收口：按同链计价并入累计器，返回快照供逐轮观测 */
  recordTurn(input: { threadId: string; modelId: string; usage: GateTurnUsage; prices?: Readonly<Record<string, ModelPrice>>; nowMs?: number }): CostGateTurnRecord;
}

/**
 * 创建成本闸有态宿主（maxThreads：线程容量上限，超出按最近活跃淘汰防无界增长）
 *
 * @returns 宿主实例
 */
export function createCostGateStore(options?: { maxThreads?: number }): CostGateStore {
  const maxThreads = options?.maxThreads ?? 512;
  const threads = new Map<string, CostGateThreadEntry>();
  return {
    judge(threadId, budgets, nowMs = Date.now()) {
      const entry = threads.get(threadId);
      if (!entry) {
        return undefined;
      }
      return judgeCostGate({ budgets, state: entry.state, nowMs });
    },
    recordTurn(input) {
      const nowMs = input.nowMs ?? Date.now();
      const turn = computeTurnCostUsd({
        modelId: input.modelId,
        usage: input.usage,
        ...(input.prices !== undefined ? { prices: input.prices } : {}),
      });
      const previous = threads.get(input.threadId);
      const state = recordCostGateSpend({
        state: previous?.state ?? { sessionSpentUsd: 0, dailySpentUsd: 0, dailyKey: dailyKeyOf(nowMs) },
        costUsd: turn.costUsd,
        nowMs,
      });
      // info 容量守卫：新线程写入前按最近活跃淘汰最旧线程（防无界增长）
      if (!previous && threads.size >= maxThreads) {
        const oldest = [...threads.entries()].sort((a, b) => a[1].lastActiveMs - b[1].lastActiveMs)[0];
        if (oldest) {
          threads.delete(oldest[0]);
        }
      }
      threads.set(input.threadId, { state, lastActiveMs: nowMs });
      return {
        turnCostUsd: turn.costUsd,
        priceSource: turn.priceSource,
        sessionSpentUsd: state.sessionSpentUsd,
        dailySpentUsd: state.dailySpentUsd,
      };
    },
  };
}
