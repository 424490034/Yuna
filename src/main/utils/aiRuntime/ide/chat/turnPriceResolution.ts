/**
 * 轮次单价解析：设置单价表（用户显式覆盖）→ 目录（发现值/内置）→ 未知
 *
 * 口径：
 * - 设置单价表命中：整条使用用户显式价目（最高优先）；
 * - 设置未命中：目录命中按目录口径计价（发现值优先于内置价表，输入去重，缓存读/写独立计价）；
 * - 均未命中：金额记 0（只统计 token），来源标记供观测。
 */

import type { CostAttributionOptions, ModelPrice } from '../stats/costAttributionCore';
import { computeBuiltinCatalogCost, queryModelPricingCard } from '../stats/pricingCatalog';
import type { PriceResolutionSource } from '../stats/pricingCatalogCore';

/** 轮次单价解析结论 */
export interface TurnPriceResolution {
  /** 生效单价（用于归因记录；未知时为 null） */
  price: ModelPrice | null;
  /** 成本归因选项（目录口径解析器；回落路径为 undefined） */
  options: CostAttributionOptions | undefined;
  /** 单价解析来源 */
  source: PriceResolutionSource;
}

/**
 * 解析本轮生效单价与来源
 *
 * @param input 解析入参：模型 id / 输入 token 总量 / 设置单价表
 * @returns 单价解析结论
 */
export function resolveTurnPrice(input: {
  modelId: string;
  inputTokens: number;
  prices?: Readonly<Record<string, ModelPrice>>;
}): TurnPriceResolution {
  // info 设置单价表命中：用户显式覆盖最高优先
  const settingsPrice = input.prices?.[input.modelId];
  if (settingsPrice) {
    return { price: settingsPrice, options: undefined, source: 'settings' };
  }
  // info 目录命中：按目录口径计价（发现值优先于内置价表，输入去重，缓存腿独立计价）
  const catalogCard = queryModelPricingCard(input.modelId, input.inputTokens);
  if (catalogCard) {
    return {
      price: {
        inputPerMillion: catalogCard.inputPerMillion,
        outputPerMillion: catalogCard.outputPerMillion,
        cacheReadPerMillion: catalogCard.cacheReadPerMillion,
      },
      options: {
        costResolver: (sample) => computeBuiltinCatalogCost(sample, catalogCard),
      },
      source: 'catalog',
    };
  }
  // info 均未命中：按未知计（只统计 token）
  return { price: null, options: undefined, source: 'unknown' };
}
