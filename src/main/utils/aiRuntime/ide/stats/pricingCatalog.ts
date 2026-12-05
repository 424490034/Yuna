/**
 * 内置模型定价目录：首批登记条目 + 查询门面（命中/回落计数可观测）
 *
 * 口径：
 * - 登记值取各 provider 公开定价页的 USD 单价（每百万 token），查不清的不登；
 * - 条目经定价目录内核校验构建，非法条目告警跳过；
 * - 设置域 agent.modelPrices 的目录外模型仍走设置单价表回落（目录优先）。
 */

import { aiLogger } from '../../../logger';
import {
  buildPricingCatalog,
  computeCatalogCost,
  resolveEffectivePricingCard,
  resolvePricingCardPriority,
  selectDiscoveredPricingForInput,
  type PricingCard,
} from './pricingCatalogCore';
import type { CostUsageSample } from './costAttributionCore';
import { lookupDiscoveredPricing } from './discoveredPricingRegistry';
import { lookupDiscoveredModelMetadata } from '../../../aiHelper/ai/provider/discoveredModelRegistry';
import { ensureProviderModelCatalogHydrated } from '../../../aiHelper/ai/provider/providerModelCatalogStore';

/** 首批登记源（公开定价页口径；DeepSeek 卡为峰值单价，非高峰时段官方半价未折算，估算偏保守） */
const BUILTIN_PRICING_CATALOG_SOURCE: readonly unknown[] = [
  // 智谱 z.ai 公开卡（GLM-4.7）
  {
    modelId: 'glm-4.7',
    card: { inputPerMillion: 0.6, outputPerMillion: 2.2, cacheReadPerMillion: 0.11 },
  },
  // 智谱 z.ai 公开卡（GLM-5）
  {
    modelId: 'glm-5',
    card: { inputPerMillion: 1, outputPerMillion: 3.2, cacheReadPerMillion: 0.2 },
  },
  // 智谱 z.ai 公开卡（GLM-4.7-FlashX）
  {
    modelId: 'glm-4.7-flashx',
    card: { inputPerMillion: 0.07, outputPerMillion: 0.4, cacheReadPerMillion: 0.01 },
  },
  // 月之暗面公开卡（Kimi K3）；缓存写按官方 5 分钟 TTL 率单列
  {
    modelId: 'kimi-k3',
    card: {
      inputPerMillion: 3,
      outputPerMillion: 15,
      cacheReadPerMillion: 0.3,
      cacheWritePerMillion: 3,
    },
  },
  // DeepSeek 公开卡（V4 Pro）；缓存写不单独计费，写 token 按输入率计
  {
    modelId: 'deepseek-v4-pro',
    card: {
      inputPerMillion: 1.32,
      outputPerMillion: 3.96,
      cacheReadPerMillion: 0.044,
      cacheWritePerMillion: 1.32,
    },
  },
  // DeepSeek 公开卡（V4.1 Flash 及其保留别名）；缓存写按输入率计
  {
    modelId: 'deepseek-flash',
    card: {
      inputPerMillion: 0.3,
      outputPerMillion: 1.2,
      cacheReadPerMillion: 0.006,
      cacheWritePerMillion: 0.3,
    },
  },
  {
    modelId: 'deepseek-v4-flash',
    card: {
      inputPerMillion: 0.3,
      outputPerMillion: 1.2,
      cacheReadPerMillion: 0.006,
      cacheWritePerMillion: 0.3,
    },
  },
];

/** 内置目录（模块加载时校验构建，非法条目告警跳过） */
const builtinCatalog = buildPricingCatalog({
  source: BUILTIN_PRICING_CATALOG_SOURCE,
  onInvalid: (modelId) => aiLogger.warn(`[pricing-catalog] 非法定价条目已跳过: ${modelId}`),
});

/** 查询计数（目录命中 / 回落） */
const lookupStats = { hits: 0, misses: 0 };

/**
 * 查询模型目录单价卡（含长上下文分档；未登记返回 null）
 *
 * @param modelId 模型 id
 * @param inputTokens 输入 token 总量（分档判定用）
 * @returns 生效单价卡或 null
 */
export function queryModelPricingCard(modelId: string, inputTokens: number): PricingCard | null {
  // info 首次查询时从持久化目录恢复发现单价索引（失败静默回退内置目录）
  ensureProviderModelCatalogHydrated();
  const entry = builtinCatalog.get(modelId);
  const fallbackCard = entry ? resolveEffectivePricingCard(entry, inputTokens) : null;
  // info 发现单价按输入 token 应用长上下文分档（长上下文数据登记在元数据）
  const discovered = selectDiscoveredPricingForInput({
    discovered: lookupDiscoveredPricing(modelId),
    longContext: lookupDiscoveredModelMetadata(modelId)?.longContext,
    inputTokens,
  });
  const card = resolvePricingCardPriority({
    discovered,
    fallback: fallbackCard,
  });
  if (!card) {
    lookupStats.misses += 1;
    return null;
  }
  lookupStats.hits += 1;
  return card;
}

/** 读取目录口径成本（去重输入后分腿计价） */
export function computeBuiltinCatalogCost(
  sample: CostUsageSample,
  card: PricingCard,
): number {
  return computeCatalogCost(sample, card);
}

/** 读取目录查询计数 */
export function readPricingCatalogLookupStats(): { hits: number; misses: number } {
  return { ...lookupStats };
}

/** 读取内置目录条目数（校验放行核验用） */
export function readPricingCatalogEntryCount(): number {
  return builtinCatalog.size;
}

/** 测试钩子：重置查询计数 */
export function resetPricingCatalogLookupStatsForTest(): void {
  lookupStats.hits = 0;
  lookupStats.misses = 0;
}
