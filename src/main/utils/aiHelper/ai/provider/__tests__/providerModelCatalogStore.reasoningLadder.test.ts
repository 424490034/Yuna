/**
 * @jest-environment node
 */
// info 目录存储 reasoning 梯度单测：落库可读 / 目录转列表透传 / 索引重建命中

import {
  catalogToModelItems,
  readProviderModelCatalog,
  recordProviderModelDiscovery,
  resetProviderModelCatalogHydrationForTest,
} from '../providerModelCatalogStore';
import {
  clearDiscoveredModelRegistry,
  lookupDiscoveredReasoningLadder,
} from '../discoveredModelRegistry';
import { clearDiscoveredPricingRegistry } from '../../../../aiRuntime/ide/stats/discoveredPricingRegistry';
import { IDE_YUNA_SETTINGS_GLOBAL_KEY } from '../../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { resetProviderModelCatalogStorageForTest } from '../providerModelCatalogStorage';

/** 测试用梯度 */
const LADDER = {
  efforts: ['minimal', 'high'],
  defaultEffort: 'high',
  requiresEffort: true,
  source: 'flat' as const,
};

beforeEach(() => {
  delete (globalThis as Record<string, unknown>)[IDE_YUNA_SETTINGS_GLOBAL_KEY];
  resetProviderModelCatalogStorageForTest();
  resetProviderModelCatalogHydrationForTest();
  clearDiscoveredModelRegistry();
  clearDiscoveredPricingRegistry();
});

describe('providerModelCatalogStore reasoning 梯度持久化', () => {
  it('发现梯度落库、目录回读与转列表透传', () => {
    recordProviderModelDiscovery(
      'prov-1',
      [{ id: 'm-a', reasoningLadder: LADDER }],
      1000,
    );

    const catalog = readProviderModelCatalog('prov-1');
    expect(catalog?.models[0].reasoningLadder).toEqual(LADDER);
    expect(catalogToModelItems(catalog!)[0].reasoningLadder).toEqual(LADDER);
    expect(lookupDiscoveredReasoningLadder('m-a')).toEqual(LADDER);
  });

  it('仅梯度无元数据时也可重建索引', () => {
    recordProviderModelDiscovery(
      'prov-1',
      [{ id: 'm-no-metadata', reasoningLadder: LADDER }],
      1000,
    );

    expect(lookupDiscoveredReasoningLadder('m-no-metadata')).toEqual(LADDER);
  });

  it('模型移除后梯度索引同步清理', () => {
    recordProviderModelDiscovery(
      'prov-1',
      [{ id: 'm-a', reasoningLadder: LADDER }],
      1000,
    );
    recordProviderModelDiscovery('prov-1', [], 2000);
    recordProviderModelDiscovery('prov-1', [], 3000);
    expect(readProviderModelCatalog('prov-1')?.models).toEqual([]);
    expect(lookupDiscoveredReasoningLadder('m-a')).toBeUndefined();
  });
});
