/**
 * providerModelCatalogCore 单测：权威目录合并 / drop-list 保留 / 形状校验
 */
import {
  DEFAULT_CATALOG_MAX_MISSES,
  mergeProviderModelCatalog,
  normalizeCatalog,
  type ProviderModelCatalog,
} from '../providerModelCatalogCore';

/** 构造上次权威目录 */
function makeCatalog(models: Array<{ id: string; name?: string; lastSeenAt: number; missCount: number }>): ProviderModelCatalog {
  return {
    models: models.map((m) => ({ id: m.id, ...(m.name !== undefined ? { name: m.name } : {}), lastSeenAt: m.lastSeenAt, missCount: m.missCount })),
    updatedAt: 100,
  };
}

describe('mergeProviderModelCatalog', () => {
  it('首次合并：全量入库并标注 lastSeenAt 与零未出现计数', () => {
    const result = mergeProviderModelCatalog({
      fresh: [
        { id: 'm-a', name: 'Model A' },
        { id: 'm-b' },
      ],
      now: 1000,
    });
    expect(result.models).toEqual([
      { id: 'm-a', name: 'Model A', lastSeenAt: 1000, missCount: 0 },
      { id: 'm-b', lastSeenAt: 1000, missCount: 0 },
    ]);
    expect(result.removed).toEqual([]);
  });

  it('单次未出现的模型保留并累加未出现计数，lastSeenAt 不变', () => {
    const previous = makeCatalog([
      { id: 'm-a', name: 'A', lastSeenAt: 100, missCount: 0 },
      { id: 'm-b', name: 'B', lastSeenAt: 100, missCount: 0 },
    ]);
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [{ id: 'm-a', name: 'A2' }],
      now: 2000,
    });
    // m-b 未出现：保留（missCount 1），lastSeenAt 保持上次出现时间
    expect(result.models).toEqual([
      { id: 'm-a', name: 'A2', lastSeenAt: 2000, missCount: 0 },
      { id: 'm-b', name: 'B', lastSeenAt: 100, missCount: 1 },
    ]);
    expect(result.removed).toEqual([]);
  });

  it('连续两次未出现的模型被移除并记入 removed', () => {
    const previous = makeCatalog([
      { id: 'm-a', lastSeenAt: 100, missCount: 1 },
      { id: 'm-b', lastSeenAt: 100, missCount: 0 },
    ]);
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [{ id: 'm-b' }],
      now: 3000,
    });
    // m-a 连续第 2 次未出现：移除
    expect(result.models.map((m) => m.id)).toEqual(['m-b']);
    expect(result.removed).toEqual(['m-a']);
  });

  it('重新出现的模型未出现计数清零', () => {
    const previous = makeCatalog([{ id: 'm-a', lastSeenAt: 100, missCount: 1 }]);
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [{ id: 'm-a' }],
      now: 3000,
    });
    expect(result.models).toEqual([{ id: 'm-a', lastSeenAt: 3000, missCount: 0 }]);
    expect(result.removed).toEqual([]);
  });

  it('本次新增的模型并入且不排在保留模型之前丢失', () => {
    const previous = makeCatalog([{ id: 'old', lastSeenAt: 100, missCount: 0 }]);
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [{ id: 'new-1' }, { id: 'new-2' }],
      now: 4000,
    });
    expect(result.models.map((m) => m.id)).toEqual(['new-1', 'new-2', 'old']);
  });

  it('fresh 列表按 id 去重并过滤非法条目', () => {
    const result = mergeProviderModelCatalog({
      fresh: [{ id: 'm-a' }, { id: 'm-a', name: 'dup' }, { id: '  ' }, { id: 42 as unknown as string }],
      now: 1000,
    });
    expect(result.models).toEqual([{ id: 'm-a', lastSeenAt: 1000, missCount: 0 }]);
  });

  it('maxMisses 可配置为 1 时单次未出现即移除', () => {
    const previous = makeCatalog([{ id: 'm-gone', lastSeenAt: 100, missCount: 0 }]);
    const result = mergeProviderModelCatalog({
      previous,
      fresh: [],
      now: 2000,
      maxMisses: 1,
    });
    expect(result.models).toEqual([]);
    expect(result.removed).toEqual(['m-gone']);
  });

  it('缺省容忍次数为 2', () => {
    expect(DEFAULT_CATALOG_MAX_MISSES).toBe(2);
  });
});

describe('normalizeCatalog', () => {
  it('合法目录原样通过（补齐字段）', () => {
    const catalog = normalizeCatalog({
      models: [{ id: 'm-a', name: 'A', lastSeenAt: 1, missCount: 0 }],
      updatedAt: 9,
    });
    expect(catalog).toEqual({
      models: [{ id: 'm-a', name: 'A', lastSeenAt: 1, missCount: 0 }],
      updatedAt: 9,
    });
  });

  it('残缺条目被剔除而非整目录拒绝', () => {
    const catalog = normalizeCatalog({
      models: [
        { id: 'm-a', lastSeenAt: 1, missCount: 0 },
        { id: '', lastSeenAt: 1, missCount: 0 },
        { id: 'm-b' },
      ],
      updatedAt: 9,
    });
    // m-b 缺 lastSeenAt/missCount：剔除，保留合法 m-a
    expect(catalog?.models.map((m) => m.id)).toEqual(['m-a']);
  });

  it('非法形状返回 undefined', () => {
    expect(normalizeCatalog(undefined)).toBeUndefined();
    expect(normalizeCatalog('nope')).toBeUndefined();
    expect(normalizeCatalog({ models: 'nope', updatedAt: 1 })).toBeUndefined();
    expect(normalizeCatalog({ models: [], updatedAt: 'x' })).toBeUndefined();
  });
});
