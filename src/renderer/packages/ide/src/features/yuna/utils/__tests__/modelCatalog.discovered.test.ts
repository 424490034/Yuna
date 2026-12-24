// info 渲染层发现结果合并单测：用户显式值优先，发现值补缺，未提供不产生键

import {
  createEmptyUserModel,
  mergeDiscoveredProviderModels,
  type UserModelEntry,
} from '../../../../../../agent-chat/src/utils/modelCatalog';

/** 构造指定 provider 的已有条目 */
function makeEntry(overrides: Partial<UserModelEntry>): UserModelEntry {
  return {
    ...createEmptyUserModel('prov-1'),
    requestName: 'm-a',
    displayName: 'A',
    ...overrides,
  };
}

describe('mergeDiscoveredProviderModels 发现元数据', () => {
  it('新条目采用发现到的上下文/输出/视觉能力', () => {
    const blank = createEmptyUserModel('prov-1');
    const merged = mergeDiscoveredProviderModels([blank], 'prov-1', [
      {
        requestName: 'm-a',
        contextWindowTokens: 200_000,
        maxOutputTokens: 8_000,
        supportsVision: true,
      },
    ]);
    const entry = merged.entries[0];
    expect(entry.contextWindowTokens).toBe(200_000);
    expect(entry.maxOutputTokens).toBe(8_000);
    expect(entry.supportsVision).toBe(true);
  });

  it('用户显式上下文窗口与视觉配置优先于发现值', () => {
    const existing = makeEntry({ contextWindowTokens: 32_000, supportsVision: false });
    const merged = mergeDiscoveredProviderModels([existing], 'prov-1', [
      { requestName: 'm-a', contextWindowTokens: 200_000, supportsVision: true },
    ]);
    const entry = merged.entries[0];
    expect(entry.contextWindowTokens).toBe(32_000);
    expect(entry.supportsVision).toBe(false);
  });

  it('发现结果未提供字段时不写入条目键', () => {
    const existing = makeEntry({});
    const merged = mergeDiscoveredProviderModels([existing], 'prov-1', [{ requestName: 'm-a' }]);
    const entry = merged.entries[0];
    expect(entry.supportsVision).toBeUndefined();
    expect(entry.contextWindowTokens).toBeUndefined();
  });
});
