/**
 * @jest-environment node
 */
// info 权威目录 reasoning 梯度持久化单测：落库 / 缺失沿用 / 归一丢弃非法

import {
  mergeProviderModelCatalog,
  normalizeCatalog,
  type ProviderModelCatalog,
} from '../providerModelCatalogCore';

/** 测试用梯度 */
const LADDER = {
  efforts: ['low', 'high'],
  defaultEffort: 'high',
  requiresEffort: false,
  source: 'object' as const,
};

describe('providerModelCatalogCore reasoning 梯度持久化', () => {
  it('本次发现梯度随条目落库', () => {
    const result = mergeProviderModelCatalog({
      fresh: [{ id: 'm-a', reasoningLadder: LADDER }],
      now: 1000,
    });
    expect(result.models[0].reasoningLadder).toEqual(LADDER);
  });

  it('本次缺省梯度时沿用上次缓存', () => {
    const previous: ProviderModelCatalog = {
      models: [
        { id: 'm-a', reasoningLadder: LADDER, lastSeenAt: 100, missCount: 0 },
      ],
      updatedAt: 100,
    };
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [{ id: 'm-a' }],
      now: 200,
    });
    expect(result.models[0].reasoningLadder).toEqual(LADDER);
  });

  it('目录归一保留合法梯度、丢弃非法梯度', () => {
    const ok = normalizeCatalog({
      models: [
        { id: 'm-a', reasoningLadder: LADDER, lastSeenAt: 1, missCount: 0 },
      ],
      updatedAt: 1,
    });
    expect(ok?.models[0].reasoningLadder).toEqual(LADDER);

    const bad = normalizeCatalog({
      models: [
        { id: 'm-a', reasoningLadder: 'nope', lastSeenAt: 1, missCount: 0 },
      ],
      updatedAt: 1,
    });
    expect(bad?.models[0].reasoningLadder).toBeUndefined();
  });
});
