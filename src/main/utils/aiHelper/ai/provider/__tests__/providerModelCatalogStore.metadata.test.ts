/**
 * @jest-environment node
 */
// info 目录存储元数据单测：落库可读 / 索引重建 / 发现单价参与查询

import {
  catalogToModelItems,
  readProviderModelCatalog,
  recordProviderModelDiscovery,
  resetProviderModelCatalogHydrationForTest,
} from '../providerModelCatalogStore';
import {
  clearDiscoveredModelRegistry,
  lookupDiscoveredModelMetadata,
} from '../discoveredModelRegistry';
import { clearDiscoveredPricingRegistry } from '../../../../aiRuntime/ide/stats/discoveredPricingRegistry';
import { queryModelPricingCard, resetPricingCatalogLookupStatsForTest } from '../../../../aiRuntime/ide/stats/pricingCatalog';
import { IDE_YUNA_SETTINGS_GLOBAL_KEY } from '../../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { resetProviderModelCatalogStorageForTest } from '../providerModelCatalogStorage';

beforeEach(() => {
  delete (globalThis as Record<string, unknown>)[IDE_YUNA_SETTINGS_GLOBAL_KEY];
  resetProviderModelCatalogStorageForTest();
  resetProviderModelCatalogHydrationForTest();
  clearDiscoveredModelRegistry();
  clearDiscoveredPricingRegistry();
  resetPricingCatalogLookupStatsForTest();
});

describe('providerModelCatalogStore 元数据持久化', () => {
  it('发现结果元数据落库并可由目录回读', () => {
    recordProviderModelDiscovery(
      'prov-1',
      [
        {
          id: 'm-a',
          name: 'Model A',
          metadata: {
            contextWindow: 128_000,
            maxOutputTokens: 8_000,
            supportsVision: true,
            pricing: { inputPerMillion: 1, outputPerMillion: 2 },
          },
        },
      ],
      1000,
    );

    const catalog = readProviderModelCatalog('prov-1');
    expect(catalog?.models[0].metadata).toMatchObject({
      contextWindow: 128_000,
      maxOutputTokens: 8_000,
      supportsVision: true,
    });
    expect(catalogToModelItems(catalog!)[0].metadata?.contextWindow).toBe(128_000);
  });

  it('落库后元数据索引与发现单价可直接命中', () => {
    recordProviderModelDiscovery(
      'prov-1',
      [
        {
          id: 'm-a',
          metadata: {
            contextWindow: 128_000,
            supportsReasoning: true,
            pricing: { inputPerMillion: 3, outputPerMillion: 4 },
          },
        },
      ],
      1000,
    );

    expect(lookupDiscoveredModelMetadata('m-a')).toMatchObject({
      contextWindow: 128_000,
      supportsReasoning: true,
    });
    expect(queryModelPricingCard('m-a', 0)).toEqual({
      inputPerMillion: 3,
      outputPerMillion: 4,
    });
  });

  it('模型从目录移除后索引同步清理', () => {
    recordProviderModelDiscovery('prov-1', [{ id: 'm-a', metadata: { contextWindow: 1_000 } }], 1000);
    recordProviderModelDiscovery('prov-1', [], 2000);
    recordProviderModelDiscovery('prov-1', [], 3000);
    expect(readProviderModelCatalog('prov-1')?.models).toEqual([]);
    expect(lookupDiscoveredModelMetadata('m-a')).toBeUndefined();
  });
});
