/**
 * OMP Provider 目录合并单测：种子目录 / 元数据与 usage 可选字段 / 未出现模型保留
 */
import {
  DEFAULT_OMP_CATALOG_MAX_MISSES,
  buildOmpSeedCatalog,
  mergeOmpProviderCatalog,
  type OmpProviderCatalog,
} from '../catalogMerge';
import { getOmpProviderDefinition } from '../registry';
import type { OmpProviderDefinition } from '../types';

/** 读取定义（测试内缺失直接失败） */
function requireDefinition(id: string): OmpProviderDefinition {
  const definition = getOmpProviderDefinition(id);
  if (!definition) {
    throw new Error(`missing definition: ${id}`);
  }
  return definition;
}

describe('mergeOmpProviderCatalog', () => {
  it('从定义种子模型构建初始目录', () => {
    const catalog = buildOmpSeedCatalog(requireDefinition('devin'), 500);
    expect(catalog.updatedAt).toBe(500);
    expect(catalog.models).toEqual([
      { id: 'swe-1-6', name: 'SWE-1.6', lastSeenAt: 500, missCount: 0 },
    ]);
  });

  it('首次合并保留发现元数据（含 pricing）与 usage', () => {
    const result = mergeOmpProviderCatalog({
      fresh: [
        {
          id: 'm-a',
          name: 'Model A',
          metadata: {
            contextWindow: 200_000,
            pricing: { inputPerMillion: 1.5, outputPerMillion: 6 },
          },
          usage: { quotaRemaining: 12, requestCount: 3 },
        },
      ],
      now: 1_000,
    });
    expect(result.removed).toEqual([]);
    expect(result.models[0]).toMatchObject({
      id: 'm-a',
      name: 'Model A',
      lastSeenAt: 1_000,
      missCount: 0,
      metadata: {
        contextWindow: 200_000,
        pricing: { inputPerMillion: 1.5, outputPerMillion: 6 },
      },
      usage: { quotaRemaining: 12, requestCount: 3 },
    });
  });

  it('本次缺失字段沿用历史元数据与 usage', () => {
    const previous: OmpProviderCatalog = {
      updatedAt: 100,
      models: [
        {
          id: 'm-a',
          metadata: { contextWindow: 100_000, pricing: { inputPerMillion: 2 } },
          usage: { quotaRemaining: 9 },
          lastSeenAt: 100,
          missCount: 0,
        },
      ],
    };
    const result = mergeOmpProviderCatalog({
      previous,
      fresh: [{ id: 'm-a', usage: { requestCount: 4 } }],
      now: 200,
    });
    expect(result.models[0]).toMatchObject({
      id: 'm-a',
      metadata: { contextWindow: 100_000, pricing: { inputPerMillion: 2 } },
      usage: { quotaRemaining: 9, requestCount: 4 },
    });
  });

  it('未出现的模型累加 missCount，超过阈值后移除', () => {
    const previous: OmpProviderCatalog = {
      updatedAt: 100,
      models: [
        { id: 'm-a', lastSeenAt: 100, missCount: 0 },
        { id: 'm-b', lastSeenAt: 100, missCount: DEFAULT_OMP_CATALOG_MAX_MISSES - 1 },
      ],
    };
    const result = mergeOmpProviderCatalog({
      previous,
      fresh: [{ id: 'm-a' }],
      now: 300,
    });
    expect(result.models).toEqual([
      { id: 'm-a', lastSeenAt: 300, missCount: 0 },
    ]);
    expect(result.removed).toEqual(['m-b']);
  });
});
