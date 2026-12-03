/**
 * costDashboardRows — 消耗统计行工具（纯函数）
 *
 * 职责：空行/累加、token 分项、模型单价解析。
 * 金额计价统一由调用方传入已计算好的桶，避免多处口径分叉。
 */

import type { IdeUsageEvent } from '../chat/usageStatsService';
import { findModelPrice, type EventCost } from '../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../petDesktop/petSettings';
import { convertPriceAmount, type PriceCurrency } from '../../../../../shared/ide/petPricing';
import { uncachedInputTokens } from '../../../../../shared/ide/tokenUsage';
import { queryModelPricingCard } from './pricingCatalog';
import type {
  CostDashboardPricingRow,
  CostDashboardRow,
  CostTokenBuckets,
} from './costDashboardTypes';

/** 空并集行 */
export function emptyCostRow(currency: PriceCurrency): CostDashboardRow {
  return {
    currency,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    turnCount: 0,
    pricedTurnCount: 0,
    unpricedTurnCount: 0,
    aiuNano: null,
  };
}

/** 累加事件到行的入参 */
export interface AccumulateCostRowInput {
  /** 目标行 */
  row: CostDashboardRow;
  /** 事件费用 */
  cost: EventCost;
  /** 事件 token 分项 */
  tokens: CostTokenBuckets;
  /** 事件是否缺价（未知价） */
  unpriced: boolean;
  /** 事件 AI credits（缺失=未知） */
  aiuNano?: number;
}

/** 出现畸形 aiuNano 的行（该行合计固定为 null） */
const poisonedAiuRows = new WeakSet<CostDashboardRow>();

/** 累加一行 AI credits（NULL=未知，不被 0 覆盖） */
function accumulateAiuNano(row: CostDashboardRow, value: number | undefined): void {
  if (value === undefined) {
    return;
  }
  if (!Number.isFinite(value) || value < 0) {
    poisonedAiuRows.add(row);
    row.aiuNano = null;
    return;
  }
  if (poisonedAiuRows.has(row)) {
    return;
  }
  row.aiuNano = row.aiuNano === null ? value : row.aiuNano + value;
}

/** 累加事件费用与 token 到行 */
export function accumulateCostRow(input: AccumulateCostRowInput): void {
  const { row, cost, tokens } = input;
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
  // info 缺价与已定价分开计数，避免未知价被当作免费混入合计
  if (input.unpriced) {
    row.unpricedTurnCount += 1;
  } else {
    row.pricedTurnCount += 1;
  }
  accumulateAiuNano(row, input.aiuNano);
}

/** 提取事件的 token 明细（输入按未缓存口径） */
export function costTokensOf(event: IdeUsageEvent): CostTokenBuckets {
  const input = uncachedInputTokens(event.input, event.cacheRead, event.cacheWrite);
  const output = Math.max(0, event.output ?? 0);
  const cacheRead = Math.max(0, event.cacheRead ?? 0);
  const cacheWrite = Math.max(0, event.cacheWrite ?? 0);
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    total: input + output + cacheRead + cacheWrite,
  };
}

/** 非负数值守卫 */
function nonNegative(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** 将单价从原币种折算到目标币种 */
function toTarget(
  amount: number,
  from: PriceCurrency,
  to: PriceCurrency,
  usdToCny: number,
): number {
  return convertPriceAmount(amount, from, to, usdToCny);
}

/**
 * 判定事件是否可定价（命中设置价目或内建目录）
 *
 * @param input 事件与设置价目表
 * @returns true=已定价（含显式 0 免费）；false=缺价（未知价）
 */
export function isEventPriced(input: {
  event: IdeUsageEvent;
  pricing: readonly PetModelPrice[];
}): boolean {
  const { event } = input;
  if (findModelPrice(event.modelId, [...input.pricing], event.providerId)) {
    return true;
  }
  return queryModelPricingCard(event.modelId, event.input ?? 0) !== null;
}

/**
 * 解析事件的模型单价（设置价目优先 → 内建目录回落）
 *
 * @param event 用量事件
 * @param pricing 设置价目表
 * @param currency 全局统计币种
 * @param usdToCny 汇率
 * @returns 单价行；均未命中返回 null
 */
export function resolveEventUnitPrice(input: {
  event: IdeUsageEvent;
  pricing: readonly PetModelPrice[];
  currency: PriceCurrency;
  usdToCny: number;
}): CostDashboardPricingRow | null {
  const { event, currency, usdToCny } = input;
  /** provider key（空值保留空串，与聚合口径一致） */
  const providerId = event.providerId?.trim() ?? '';
  /** 设置价目命中时按用户配置单价展示 */
  const configured = findModelPrice(event.modelId, [...input.pricing], event.providerId);
  if (configured) {
    return {
      providerId,
      modelId: event.modelId,
      currency,
      inputPerMillion: toTarget(configured.input, configured.currency, currency, usdToCny),
      outputPerMillion: toTarget(configured.output, configured.currency, currency, usdToCny),
      cacheReadPerMillion: toTarget(configured.cacheRead, configured.currency, currency, usdToCny),
      cacheWritePerMillion: toTarget(configured.cacheWrite, configured.currency, currency, usdToCny),
      source: 'settings',
    };
  }
  /** 内建目录按 USD 口径登记 */
  const card = queryModelPricingCard(event.modelId, event.input ?? 0);
  if (!card) {
    return null;
  }
  return {
    providerId,
    modelId: event.modelId,
    currency,
    inputPerMillion: toTarget(nonNegative(card.inputPerMillion), 'USD', currency, usdToCny),
    outputPerMillion: toTarget(nonNegative(card.outputPerMillion), 'USD', currency, usdToCny),
    cacheReadPerMillion: toTarget(
      nonNegative(card.cacheReadPerMillion ?? card.inputPerMillion),
      'USD',
      currency,
      usdToCny,
    ),
    cacheWritePerMillion: toTarget(
      nonNegative(card.cacheWritePerMillion ?? card.inputPerMillion),
      'USD',
      currency,
      usdToCny,
    ),
    source: 'catalog',
  };
}
