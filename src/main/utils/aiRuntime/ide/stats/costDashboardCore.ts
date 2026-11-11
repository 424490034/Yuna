/**
 * 消耗统计视图内核（纯函数）：按全局币种聚合区间内的费用与 token。
 *
 * 口径：
 * - 费用统一由 petUsageCost.computeEventCost 计算（设置价目优先 → 内置目录回落 → 0）；
 * - 按本地日期分桶，供趋势图与 CSV 使用；
 * - 不写回用量事件，价目/汇率变化后重算即反映最新口径。
 */

import type { IdeUsageEvent } from '../chat/usageStatsService';
import type { PeakPricingContext } from '../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../petDesktop/petSettings';
import { computeEventCost } from '../../../petDesktop/petUsageCost';
import { uncachedInputTokens } from '../../../../../shared/ide/tokenUsage';
import { formatLocalDayKey } from '../../../../../shared/ide/usagePeriod';
import type { PriceCurrency } from '../../../../../shared/ide/petPricing';

/** token 明细 */
export interface CostTokenBuckets {
  /** 未缓存输入 token */
  input: number;
  /** 输出 token */
  output: number;
  /** 缓存读取 token */
  cacheRead: number;
  /** 缓存写入 token */
  cacheWrite: number;
  /** 总 token（四桶之和） */
  total: number;
}

/** 费用明细 */
export interface CostMoneyBuckets {
  /** 输入（缓存未命中）费用 */
  input: number;
  /** 输出费用 */
  output: number;
  /** 缓存读取费用 */
  cacheRead: number;
  /** 缓存写入费用 */
  cacheWrite: number;
  /** 合计 */
  total: number;
}

/** 汇总行（总量 / 按天 / 按模型 / 按提供商共用） */
export interface CostDashboardRow extends CostMoneyBuckets {
  /** 汇总币种（全局统计币种） */
  currency: PriceCurrency;
  /** token 明细 */
  tokens: CostTokenBuckets;
  /** 计费事件数 */
  turnCount: number;
}

/** 按天行 */
export interface CostDashboardDay extends CostDashboardRow {
  /** 本地日期（YYYY-MM-DD） */
  dayKey: string;
}

/** 按模型行 */
export interface CostDashboardModelRow extends CostDashboardRow {
  /** 模型 id */
  modelId: string;
  /** 运行时 provider key（可能为空） */
  providerId: string;
}

/** 按提供商行 */
export interface CostDashboardProviderRow extends CostDashboardRow {
  /** 运行时 provider key（空值归入 unknown） */
  providerId: string;
}

/** 明细行（CSV 导出用） */
export interface CostDashboardDetailRow extends CostMoneyBuckets {
  /** 事件时间戳 */
  at: number;
  /** 模型 id */
  modelId: string;
  /** 运行时 provider key */
  providerId: string;
  /** 会话线程 id */
  threadId: string;
  /** 对话模式 */
  mode: string;
  /** 事件用途 */
  purpose: string;
  /** token 明细 */
  tokens: CostTokenBuckets;
}

/** 消耗统计结果 */
export interface CostDashboardResult {
  /** 全局统计币种 */
  currency: PriceCurrency;
  /** 区间起点 */
  fromMs: number;
  /** 区间终点 */
  toMs: number;
  /** 区间总量 */
  totals: CostDashboardRow;
  /** 按本地日期分桶（仅含有事件的日期） */
  daily: CostDashboardDay[];
  /** 按 provider + 模型聚合 */
  byModel: CostDashboardModelRow[];
  /** 按 provider 聚合 */
  byProvider: CostDashboardProviderRow[];
  /** 逐事件明细（按时间倒序） */
  details: CostDashboardDetailRow[];
}

/** 空并集行 */
function emptyRow(currency: PriceCurrency): CostDashboardRow {
  return {
    currency,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    turnCount: 0,
  };
}

/** 累加事件到行 */
function accumulateRow(
  row: CostDashboardRow,
  cost: CostMoneyBuckets,
  tokens: CostTokenBuckets
): void {
  row.input += cost.input;
  row.output += cost.output;
  row.cacheRead += cost.cacheRead;
  row.cacheWrite += cost.cacheWrite;
  row.total += cost.total;
  row.tokens.input += tokens.input;
  row.tokens.output += tokens.output;
  row.tokens.cacheRead += tokens.cacheRead;
  row.tokens.cacheWrite += tokens.cacheWrite;
  row.tokens.total += tokens.total;
  row.turnCount += 1;
}

/** 提取事件的 token 明细（输入按未缓存口径） */
function tokensOf(event: IdeUsageEvent): CostTokenBuckets {
  const input = uncachedInputTokens(event.input, event.cacheRead, event.cacheWrite);
  const output = Math.max(0, event.output ?? 0);
  const cacheRead = Math.max(0, event.cacheRead ?? 0);
  const cacheWrite = Math.max(0, event.cacheWrite ?? 0);
  return { input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite };
}

/**
 * 构建消耗统计
 * @param input 事件 / 区间 / 价目 / 全局币种上下文
 * @returns 汇总、按天、按模型、按提供商与逐事件明细
 */
export function buildCostDashboard(input: {
  events: readonly IdeUsageEvent[];
  fromMs: number;
  toMs: number;
  pricing: readonly PetModelPrice[];
  ctx: PeakPricingContext;
}): CostDashboardResult {
  const { events, fromMs, toMs, ctx } = input;
  // info 计算函数要求可变数组，转换为可读数组副本
  const pricing = [...input.pricing];
  const totals = emptyRow(ctx.currency);
  const dayMap = new Map<string, CostDashboardDay>();
  const modelMap = new Map<string, CostDashboardModelRow>();
  const providerMap = new Map<string, CostDashboardProviderRow>();
  const details: CostDashboardDetailRow[] = [];

  for (const event of events) {
    if (event.at < fromMs || event.at > toMs) {
      continue;
    }
    const cost = computeEventCost(event, pricing, ctx);
    const tokens = tokensOf(event);
    accumulateRow(totals, cost, tokens);

    const dayKey = formatLocalDayKey(new Date(event.at));
    let day = dayMap.get(dayKey);
    if (!day) {
      day = { ...emptyRow(ctx.currency), dayKey };
      dayMap.set(dayKey, day);
    }
    accumulateRow(day, cost, tokens);

    const providerId = event.providerId?.trim() ?? '';
    const modelKey = `${providerId}\u0000${event.modelId}`;
    let modelRow = modelMap.get(modelKey);
    if (!modelRow) {
      modelRow = { ...emptyRow(ctx.currency), providerId, modelId: event.modelId };
      modelMap.set(modelKey, modelRow);
    }
    accumulateRow(modelRow, cost, tokens);

    const providerKey = providerId || '(unknown)';
    let providerRow = providerMap.get(providerKey);
    if (!providerRow) {
      providerRow = { ...emptyRow(ctx.currency), providerId: providerKey };
      providerMap.set(providerKey, providerRow);
    }
    accumulateRow(providerRow, cost, tokens);

    details.push({
      at: event.at,
      modelId: event.modelId,
      providerId,
      threadId: event.threadId ?? '',
      mode: event.mode ?? '',
      purpose: event.purpose ?? 'turn',
      input: cost.input,
      output: cost.output,
      cacheRead: cost.cacheRead,
      cacheWrite: cost.cacheWrite,
      total: cost.total,
      tokens,
    });
  }

  return {
    currency: ctx.currency,
    fromMs,
    toMs,
    totals,
    daily: [...dayMap.values()].sort((a, b) => a.dayKey.localeCompare(b.dayKey)),
    byModel: [...modelMap.values()].sort((a, b) => b.total - a.total),
    byProvider: [...providerMap.values()].sort((a, b) => b.total - a.total),
    details: details.sort((a, b) => b.at - a.at),
  };
}
