/**
 * @jest-environment node
 */
// info 目录元数据持久化与合并单测：新字段落库 / 旧缓存兼容 / 本次优先且缺失沿用

import {
  mergeProviderModelCatalog,
  normalizeCatalog,
  type ProviderModelCatalog,
} from '../providerModelCatalogCore';

describe('目录元数据合并', () => {
  it('本次发现的元数据随条目落库', () => {
    const result = mergeProviderModelCatalog({
      fresh: [
        {
          id: 'm-a',
          metadata: { contextWindow: 128_000, supportsVision: true },
        },
      ],
      now: 1000,
    });
    expect(result.models[0]).toMatchObject({
      id: 'm-a',
      metadata: { contextWindow: 128_000, supportsVision: true },
      lastSeenAt: 1000,
      missCount: 0,
    });
  });

  it('本次缺省元数据时沿用上次缓存（逐字段）', () => {
    const previous: ProviderModelCatalog = {
      models: [
        {
          id: 'm-a',
          metadata: { contextWindow: 128_000, maxOutputTokens: 4_000 },
          lastSeenAt: 100,
          missCount: 0,
        },
      ],
      updatedAt: 100,
    };
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [{ id: 'm-a', metadata: { contextWindow: 200_000 } }],
      now: 200,
    });
    expect(result.models[0].metadata).toEqual({
      contextWindow: 200_000,
      maxOutputTokens: 4_000,
    });
  });

  it('本次完全无元数据时保留上次元数据', () => {
    const previous: ProviderModelCatalog = {
      models: [
        {
          id: 'm-a',
          metadata: { contextWindow: 128_000 },
          lastSeenAt: 100,
          missCount: 0,
        },
      ],
      updatedAt: 100,
    };
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [{ id: 'm-a' }],
      now: 200,
    });
    expect(result.models[0].metadata).toEqual({ contextWindow: 128_000 });
  });
});

describe('目录元数据持久化归一', () => {
  it('旧缓存无元数据字段照常工作（不产生 metadata 键）', () => {
    const catalog = normalizeCatalog({
      models: [{ id: 'm-a', name: 'A', lastSeenAt: 1, missCount: 0 }],
      updatedAt: 1,
    });
    expect(catalog?.models[0]).toEqual({
      id: 'm-a',
      name: 'A',
      lastSeenAt: 1,
      missCount: 0,
    });
    expect(catalog?.models[0] && 'metadata' in catalog.models[0]).toBe(false);
  });

  it('非法元数据整体丢弃但条目保留', () => {
    const catalog = normalizeCatalog({
      models: [
        {
          id: 'm-a',
          metadata: { contextWindow: -1, supportsVision: 'yes' },
          lastSeenAt: 1,
          missCount: 0,
        },
      ],
      updatedAt: 1,
    });
    expect(catalog?.models[0].id).toBe('m-a');
    expect(catalog?.models[0].metadata).toBeUndefined();
  });

  it('合法元数据往返归一后保持不变', () => {
    const catalog = normalizeCatalog({
      models: [
        {
          id: 'm-a',
          metadata: {
            contextWindow: 128_000,
            maxOutputTokens: 8_000,
            supportsVision: true,
            supportsReasoning: false,
            supportsTools: true,
            pricing: { inputPerMillion: 1, outputPerMillion: 2, cacheReadPerMillion: 0.1 },
          },
          lastSeenAt: 1,
          missCount: 0,
        },
      ],
      updatedAt: 1,
    });
    expect(catalog?.models[0].metadata).toEqual({
      contextWindow: 128_000,
      maxOutputTokens: 8_000,
      supportsVision: true,
      supportsReasoning: false,
      supportsTools: true,
      pricing: { inputPerMillion: 1, outputPerMillion: 2, cacheReadPerMillion: 0.1 },
    });
  });
});
