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
  clearDiscoveredModelRegistry,
  registerDiscoveredModelMetadata,
} from '../../../../aiHelper/ai/provider/discoveredModelRegistry';
import {
  ensureProviderModelCatalogHydrated,
  resetProviderModelCatalogHydrationForTest,
} from '../../../../aiHelper/ai/provider/providerModelCatalogStore';

beforeEach(() => {
  // info 先完成一次性目录水合，再清空索引，避免注册值被水合清空
  resetProviderModelCatalogHydrationForTest();
  ensureProviderModelCatalogHydrated();
  clearDiscoveredPricingRegistry();
  clearDiscoveredModelRegistry();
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

  it('发现长上下文分档按输入 token 切换', () => {
    registerDiscoveredPricing('glm-5', { inputPerMillion: 1, outputPerMillion: 3.2 });
    registerDiscoveredModelMetadata('glm-5', {
      longContext: { inputThreshold: 128_000, inputPerMillion: 2, outputPerMillion: 6.4 },
    });
    expect(queryModelPricingCard('glm-5', 200_000)).toMatchObject({
      inputPerMillion: 2,
      outputPerMillion: 6.4,
    });
    expect(queryModelPricingCard('glm-5', 100_000)).toMatchObject({
      inputPerMillion: 1,
      outputPerMillion: 3.2,
    });
  });

  it('长上下文分档含边界标记时阈值处切换', () => {
    registerDiscoveredPricing('glm-4.7', { inputPerMillion: 0.6, outputPerMillion: 2.2 });
    registerDiscoveredModelMetadata('glm-4.7', {
      longContext: {
        inputThreshold: 128_000,
        inputThresholdInclusive: true,
        inputPerMillion: 1.2,
        outputPerMillion: 4.4,
      },
    });
    expect(queryModelPricingCard('glm-4.7', 128_000)).toMatchObject({
      inputPerMillion: 1.2,
      outputPerMillion: 4.4,
    });
  });

  it('长上下文倍率档：>272K 输入/缓存 ×2、输出 ×1.5', () => {
    registerDiscoveredPricing('gpt-6.3-astra', {
      inputPerMillion: 8,
      outputPerMillion: 40,
      cacheReadPerMillion: 0.4,
    });
    registerDiscoveredModelMetadata('gpt-6.3-astra', {
      longContext: { inputThreshold: 272_000, inputMultiplier: 2, outputMultiplier: 1.5 },
    });
    // info 未达阈值保持基础单价
    expect(queryModelPricingCard('gpt-6.3-astra', 200_000)).toMatchObject({
      inputPerMillion: 8,
      outputPerMillion: 40,
      cacheReadPerMillion: 0.4,
    });
    // info 超过阈值整单切换：输入/缓存 ×2，输出 ×1.5
    expect(queryModelPricingCard('gpt-6.3-astra', 300_000)).toMatchObject({
      inputPerMillion: 16,
      outputPerMillion: 60,
      cacheReadPerMillion: 0.8,
    });
  });
});
