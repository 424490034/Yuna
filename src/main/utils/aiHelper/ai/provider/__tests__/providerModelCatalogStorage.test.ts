/**
 * @jest-environment node
 */
// info 模型目录拆库单测：目录写入独立存储、不再回写设置大对象、旧版目录一次性迁移

import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import {
  getProviderModelCatalogStore,
  readCatalogDomainFromStore,
  resetProviderModelCatalogStorageForTest,
} from '../providerModelCatalogStorage';
import {
  readProviderModelCatalog,
  recordProviderModelDiscovery,
  resetProviderModelCatalogHydrationForTest,
} from '../providerModelCatalogStore';

/** 读取设置大对象快照（不存在时为空对象） */
function readSettingsRoot(): Record<string, unknown> {
  return (
    (getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined) ?? {}
  );
}

beforeEach(() => {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
  resetProviderModelCatalogStorageForTest();
  resetProviderModelCatalogHydrationForTest();
});

describe('模型目录独立存储', () => {
  it('目录发现写入独立存储且不再写入设置大对象', () => {
    recordProviderModelDiscovery('prov-1', [{ id: 'm-a' }], 1000);
    // info 设置大对象不携带目录域（写放大已消除）
    expect(readSettingsRoot().providerModelCatalog).toBeUndefined();
    // info 独立存储可见目录
    expect(readCatalogDomainFromStore()['prov-1']).toBeDefined();
    expect(getProviderModelCatalogStore().get('providerModelCatalog')).toBeDefined();
    expect(readProviderModelCatalog('prov-1')?.models.map((m) => m.id)).toEqual(['m-a']);
  });

  it('旧版设置大对象中的目录一次性迁移到独立存储', () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      providerModelCatalog: {
        'prov-legacy': {
          models: [{ id: 'm-old', lastSeenAt: 1, missCount: 0 }],
          updatedAt: 1,
        },
      },
    });
    // info 首次读取触发迁移并返回旧版目录
    expect(readProviderModelCatalog('prov-legacy')?.models.map((m) => m.id)).toEqual(['m-old']);
    // info 迁移后独立存储已持有目录
    expect(readCatalogDomainFromStore()['prov-legacy']).toBeDefined();
  });

  it('重置后独立存储清空（不残留上个用例目录）', () => {
    recordProviderModelDiscovery('prov-1', [{ id: 'm-a' }], 1000);
    expect(readCatalogDomainFromStore()['prov-1']).toBeDefined();
    resetProviderModelCatalogStorageForTest();
    getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
    expect(readCatalogDomainFromStore()).toEqual({});
  });
});
