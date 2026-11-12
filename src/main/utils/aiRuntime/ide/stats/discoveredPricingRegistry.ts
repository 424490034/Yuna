// info 已发现模型单价的内存索引：供定价查询按模型 id 命中（持久化目录读入后重建）

import type { DiscoveredModelPricing } from '../../../aiHelper/ai/provider/discoveredModelMetadataCore';

/** 模型 id → 发现单价（每百万 token） */
const pricingByModelId = new Map<string, DiscoveredModelPricing>();

/** 写入单条发现单价（空报价忽略） */
export function registerDiscoveredPricing(
  modelId: string,
  pricing: DiscoveredModelPricing,
): void {
  if (!modelId || Object.keys(pricing).length === 0) {
    return;
  }
  pricingByModelId.set(modelId, pricing);
}

/** 清空单价索引（重建与测试用） */
export function clearDiscoveredPricingRegistry(): void {
  pricingByModelId.clear();
}

/** 按模型 id 查询发现单价（无命中返回 undefined） */
export function lookupDiscoveredPricing(
  modelId: string,
): DiscoveredModelPricing | undefined {
  return pricingByModelId.get(modelId);
}
