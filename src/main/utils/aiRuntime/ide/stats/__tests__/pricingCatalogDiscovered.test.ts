/**
 * @jest-environment node
 */
// info 发现单价优先级单测：发现值 > 内置价表；缺腿逐位回退；显式覆盖最高

import {
  queryModelPricingCard,
  resetPricingCatalogLookupStatsForTest,
} from '../pricingCatalog';
import { resolvePricingCardPriority, type PricingCard } from '../pricingCatalogCore';
import {
  clearDiscoveredPricingRegistry,
  registerDiscoveredPricing,
} from '../discoveredPricingRegistry';
import {
  ensureProviderModelCatalogHydrated,
  resetProviderModelCatalogHydrationForTest,
} from '../../../../aiHelper/ai/provider/providerModelCatalogStore';

beforeEach(() => {
  // info 先完成一次性目录水合，再清空索引，避免注册值被水合清空
  resetProviderModelCatalogHydrationForTest();
  ensureProviderModelCatalogHydrated();
  clearDiscoveredPricingRegistry();
  resetPricingCatalogLookupStatsForTest();
});

describe('resolvePricingCardPriority', () => {
  it('显式覆盖 > 发现值 > 内置回落', () => {
    const override: PricingCard = { inputPerMillion: 9, outputPerMillion: 9 };
    const fallback: PricingCard = { inputPerMillion: 1, outputPerMillion: 2 };
    expect(
      resolvePricingCardPriority({
        override,
        discovered: { inputPerMillion: 3, outputPerMillion: 4 },
        fallback,
      }),
    ).toBe(override);
    expect(
      resolvePricingCardPriority({
        discovered: { inputPerMillion: 3, outputPerMillion: 4 },
        fallback,
      }),
    ).toEqual({ inputPerMillion: 3, outputPerMillion: 4 });
    expect(resolvePricingCardPriority({ fallback })).toBe(fallback);
  });

  it('发现值缺腿时逐位回退内置卡', () => {
    const fallback: PricingCard = {
      inputPerMillion: 1,
      outputPerMillion: 2,
      cacheReadPerMillion: 0.1,
    };
    expect(
      resolvePricingCardPriority({
        discovered: { inputPerMillion: 3 },
        fallback,
      }),
    ).toEqual({
      inputPerMillion: 3,
      outputPerMillion: 2,
      cacheReadPerMillion: 0.1,
    });
  });

  it('发现值缺必需腿且无内置卡时返回 null', () => {
    expect(
      resolvePricingCardPriority({ discovered: { inputPerMillion: 3 } }),
    ).toBeNull();
  });
});

describe('queryModelPricingCard 发现单价接入', () => {
  it('发现单价覆盖内置价表', () => {
    registerDiscoveredPricing('glm-4.7', { inputPerMillion: 9, outputPerMillion: 10 });
    // info 发现值覆盖输入/输出腿；未提供的缓存读腿沿用内置卡（逐位回退）
    expect(queryModelPricingCard('glm-4.7', 0)).toMatchObject({
      inputPerMillion: 9,
      outputPerMillion: 10,
      cacheReadPerMillion: 0.11,
    });
  });

  it('未发现单价的模型仍回退内置价表', () => {
    expect(queryModelPricingCard('glm-5', 0)).toMatchObject({
      inputPerMillion: 1,
      outputPerMillion: 3.2,
    });
  });

  it('发现单价缺输出腿时回退内置卡输出腿', () => {
    registerDiscoveredPricing('glm-5', { inputPerMillion: 7 });
    expect(queryModelPricingCard('glm-5', 0)).toMatchObject({
      inputPerMillion: 7,
      outputPerMillion: 3.2,
    });
  });

  it('既无发现值也无内置条目返回 null', () => {
    expect(queryModelPricingCard('unknown-model', 0)).toBeNull();
  });
});
