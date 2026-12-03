/**
 * 消耗统计视图内核（纯函数）：按全局币种聚合区间内的费用与 token。
 *
 * 口径：
 * - 费用统一由 petUsageCost.computeEventCost 计算（设置价目优先 → 内置目录回落 → 0）；
 * - 日/周/月桶统一使用 shared/ide/usagePeriod 的本地日历口径（周一起、跨时区不漂移）；
 * - 事件先按逻辑键去重（防历史重复入账），再聚合总量/模型/提供商/用途/归类；
 * - 不写回用量事件，价目/汇率变化后重算即反映最新口径。
 */

import type { IdeUsageEvent } from '../chat/usageStatsService';
import { computeEventCost } from '../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../petDesktop/petSettings';
import type { PriceCurrency } from '../../../../../shared/ide/petPricing';
import {
  bucketKeyOf,
  bucketRangeOf,
  formatLocalDayKey,
  type UsageBucketGranularity,
} from '../../../../../shared/ide/usagePeriod';
import {
  classifyUsageEventKind,
  dedupeUsageEvents,
  normalizeUsagePurpose,
  resolveAgentType,
  type AgentType,
  type UsageEventKind,
} from './usageEventClassCore';
import {
  accumulateCostRow,
  costTokensOf,
  emptyCostRow,
  isEventPriced,
  resolveEventUnitPrice,
} from './costDashboardRows';
import type {
  CostDashboardAgentTypeRow,
  CostDashboardBucketRow,
  CostDashboardDay,
  CostDashboardDetailRow,
  CostDashboardInput,
  CostDashboardKindRow,
  CostDashboardModelRow,
  CostDashboardPricingRow,
  CostDashboardProviderRow,
  CostDashboardPurposeRow,
  CostDashboardResult,
} from './costDashboardTypes';

export type * from './costDashboardTypes';

/** 按桶粒度取桶行（周/月共享同一形状） */
function ensureBucketRow(
  map: Map<string, CostDashboardBucketRow>,
  atMs: number,
  granularity: UsageBucketGranularity,
  currency: PriceCurrency,
): CostDashboardBucketRow {
  const key = bucketKeyOf(atMs, granularity);
  let row = map.get(key);
  if (!row) {
    const range = bucketRangeOf(atMs, granularity);
    row = {
      ...emptyCostRow(currency),
      bucketKey: key,
      startMs: range.startMs,
      endMs: range.endMs,
    };
    map.set(key, row);
  }
  return row;
}

/** 确保按模型行存在 */
function ensureModelRow(
  map: Map<string, CostDashboardModelRow>,
  event: IdeUsageEvent,
  currency: PriceCurrency,
): CostDashboardModelRow {
  /** provider key 归一（空值保留空串） */
  const providerId = event.providerId?.trim() ?? '';
  /** provider + 模型复合键 */
  const key = `${providerId}\u0000${event.modelId}`;
  let row = map.get(key);
  if (!row) {
    row = { ...emptyCostRow(currency), providerId, modelId: event.modelId };
    map.set(key, row);
  }
  return row;
}

/** 确保按提供商行存在 */
function ensureProviderRow(
  map: Map<string, CostDashboardProviderRow>,
  providerId: string,
  currency: PriceCurrency,
): CostDashboardProviderRow {
  /** 空 provider 归入 unknown，避免散落空键 */
  const key = providerId || '(unknown)';
  let row = map.get(key);
  if (!row) {
    row = { ...emptyCostRow(currency), providerId: key };
    map.set(key, row);
  }
  return row;
}

/** 确保按用途行存在 */
function ensurePurposeRow(
  map: Map<string, CostDashboardPurposeRow>,
  purpose: string,
  kind: UsageEventKind,
  currency: PriceCurrency,
): CostDashboardPurposeRow {
  let row = map.get(purpose);
  if (!row) {
    row = { ...emptyCostRow(currency), purpose, kind };
    map.set(purpose, row);
  }
  return row;
}

/** 确保按归类行存在 */
function ensureKindRow(
  map: Map<UsageEventKind, CostDashboardKindRow>,
  kind: UsageEventKind,
  currency: PriceCurrency,
): CostDashboardKindRow {
  let row = map.get(kind);
  if (!row) {
    row = { ...emptyCostRow(currency), kind };
    map.set(kind, row);
  }
  return row;
}

/** 确保按代理来源行存在 */
function ensureAgentTypeRow(
  map: Map<AgentType, CostDashboardAgentTypeRow>,
  agentType: AgentType,
  currency: PriceCurrency,
): CostDashboardAgentTypeRow {
  let row = map.get(agentType);
  if (!row) {
    row = { ...emptyCostRow(currency), agentType };
    map.set(agentType, row);
  }
  return row;
}

/**
 * 构建消耗统计
 * @param input 事件 / 区间 / 价目 / 全局币种上下文
 * @returns 汇总、日/周/月桶、按模型/提供商/用途/归类、单价与逐事件明细
 */
export function buildCostDashboard(input: CostDashboardInput): CostDashboardResult {
  const { fromMs, toMs, ctx } = input;
  /** 逻辑去重后的事件（同 usageKey 只计一次） */
  const events = dedupeUsageEvents(input.events);
  /** 设置价目（computeEventCost 要求可变数组） */
  const pricing: PetModelPrice[] = [...input.pricing];
  /** 总量行 */
  const totals = emptyCostRow(ctx.currency);
  /** 日桶 */
  const dayMap = new Map<string, CostDashboardDay>();
  /** 周桶 */
  const weekMap = new Map<string, CostDashboardBucketRow>();
  /** 月桶 */
  const monthMap = new Map<string, CostDashboardBucketRow>();
  /** 模型桶 */
  const modelMap = new Map<string, CostDashboardModelRow>();
  /** 提供商桶 */
  const providerMap = new Map<string, CostDashboardProviderRow>();
  /** 用途桶 */
  const purposeMap = new Map<string, CostDashboardPurposeRow>();
  /** 归类桶 */
  const kindMap = new Map<UsageEventKind, CostDashboardKindRow>();
  /** 代理来源桶 */
  const agentTypeMap = new Map<AgentType, CostDashboardAgentTypeRow>();
  /** 单价桶（provider + 模型首次命中为准） */
  const pricingMap = new Map<string, CostDashboardPricingRow>();
  /** 逐事件明细 */
  const details: CostDashboardDetailRow[] = [];

  for (const event of events) {
    if (event.at < fromMs || event.at > toMs) {
      continue;
    }
    /** 事件费用（已折算全局币种） */
    const cost = computeEventCost(event, pricing, ctx);
    /** 事件 token 分项 */
    const tokens = costTokensOf(event);
    /** 事件归类 */
    const kind = classifyUsageEventKind(event);
    /** 归一用途 */
    const purpose = normalizeUsagePurpose(event.purpose);
    /** provider key 归一 */
    const providerId = event.providerId?.trim() ?? '';
    /** 事件是否缺价（未知价；显式 0 免费仍算已定价） */
    const unpriced = !isEventPriced({ event, pricing });
    /** 代理来源维度（缺省按主代理） */
    const agentType = resolveAgentType(event);
    accumulateCostRow({ row: totals, cost, tokens, unpriced, aiuNano: event.aiuNano });

    /** 日桶 */
    const dayKey = formatLocalDayKey(new Date(event.at));
    let day = dayMap.get(dayKey);
    if (!day) {
      day = { ...emptyCostRow(ctx.currency), dayKey };
      dayMap.set(dayKey, day);
    }
    accumulateCostRow({ row: day, cost, tokens, unpriced, aiuNano: event.aiuNano });

    accumulateCostRow({
      row: ensureBucketRow(weekMap, event.at, 'week', ctx.currency),
      cost,
      tokens,
      unpriced,
      aiuNano: event.aiuNano,
    });
    accumulateCostRow({
      row: ensureBucketRow(monthMap, event.at, 'month', ctx.currency),
      cost,
      tokens,
      unpriced,
      aiuNano: event.aiuNano,
    });
    accumulateCostRow({
      row: ensureModelRow(modelMap, event, ctx.currency),
      cost,
      tokens,
      unpriced,
      aiuNano: event.aiuNano,
    });
    accumulateCostRow({
      row: ensureProviderRow(providerMap, providerId, ctx.currency),
      cost,
      tokens,
      unpriced,
      aiuNano: event.aiuNano,
    });
    accumulateCostRow({
      row: ensurePurposeRow(purposeMap, purpose, kind, ctx.currency),
      cost,
      tokens,
      unpriced,
      aiuNano: event.aiuNano,
    });
    accumulateCostRow({
      row: ensureKindRow(kindMap, kind, ctx.currency),
      cost,
      tokens,
      unpriced,
      aiuNano: event.aiuNano,
    });
    accumulateCostRow({
      row: ensureAgentTypeRow(agentTypeMap, agentType, ctx.currency),
      cost,
      tokens,
      unpriced,
      aiuNano: event.aiuNano,
    });

    /** 单价按 provider + 模型首次命中记录（避免逐事件重复解析目录） */
    const priceKey = `${providerId}\u0000${event.modelId}`;
    if (!pricingMap.has(priceKey)) {
      const unit = resolveEventUnitPrice({
        event,
        pricing,
        currency: ctx.currency,
        usdToCny: ctx.usdToCny,
      });
      if (unit) {
        pricingMap.set(priceKey, unit);
      }
    }

    details.push({
      at: event.at,
      modelId: event.modelId,
      providerId,
      threadId: event.threadId ?? '',
      mode: event.mode ?? '',
      purpose,
      ...(event.gatewayId ? { gatewayId: event.gatewayId } : {}),
      ...(event.gatewayName ? { gatewayName: event.gatewayName } : {}),
      input: cost.input,
      output: cost.output,
      cacheRead: cost.cacheRead,
      cacheWrite: cost.cacheWrite,
      total: cost.total,
      tokens,
      unpriced,
      agentType,
      // info 缺失或畸形均按未知（null），不得降级为 0
      aiuNano:
        event.aiuNano !== undefined && Number.isFinite(event.aiuNano) && event.aiuNano >= 0
          ? event.aiuNano
          : null,
    });
  }

  return {
    currency: ctx.currency,
    fromMs,
    toMs,
    totals,
    daily: [...dayMap.values()].sort((a, b) => a.dayKey.localeCompare(b.dayKey)),
    weekly: [...weekMap.values()].sort((a, b) => a.bucketKey.localeCompare(b.bucketKey)),
    monthly: [...monthMap.values()].sort((a, b) => a.bucketKey.localeCompare(b.bucketKey)),
    byModel: [...modelMap.values()].sort((a, b) => b.total - a.total),
    byProvider: [...providerMap.values()].sort((a, b) => b.total - a.total),
    byPurpose: [...purposeMap.values()].sort((a, b) => b.total - a.total),
    byKind: [...kindMap.values()].sort((a, b) => b.total - a.total),
    byAgentType: [...agentTypeMap.values()].sort((a, b) => b.total - a.total),
    pricing: [...pricingMap.values()].sort((a, b) =>
      `${a.providerId}:${a.modelId}`.localeCompare(`${b.providerId}:${b.modelId}`),
    ),
    details: details.sort((a, b) => b.at - a.at),
    duplicatesSkipped: input.events.length - events.length,
  };
}
