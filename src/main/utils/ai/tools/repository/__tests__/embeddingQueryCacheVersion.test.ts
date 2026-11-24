/**
 * @jest-environment node
 */
// info 查询向量缓存版本单测：键包含索引版本、命中不重复向量化、不同版本重新计算
const mockState = { registered: true };

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../../../../aiRuntime/core/modelFactory', () => ({
  createEmbeddingModel: jest.fn(),
}));

jest.mock('../../../../aiRuntime/core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: jest.fn(),
}));

jest.mock('../../../../nodeServer/store/ai/vectorModel', () => ({
  VectorModelStore: { queryAll: jest.fn() },
}));

jest.mock('../../../../aiHelper/ai/integration', () => ({
  initializeAiHelper: jest.fn(),
}));

jest.mock('../../../../aiHelper/aiCore/core/providers', () => ({
  extensionRegistry: {
    has: jest.fn(() => mockState.registered),
  },
}));

jest.mock('../../../../aiRuntime/inference/localEmbeddingProvider', () => ({
  embedTexts: jest.fn(async (texts: string[]) => texts.map(() => [0.1, 0.2, 0.3])),
}));

import { embedTexts } from '../../../../aiRuntime/inference/localEmbeddingProvider';
import {
  BoundedLruCache,
  embeddingQueryCache,
  makeEmbeddingCacheKey,
} from '../embeddingQueryCache';
import { EmbeddingService } from '../EmbeddingService';

describe('makeEmbeddingCacheKey 索引版本', () => {
  it('同模型同文本同版本键一致', () => {
    expect(makeEmbeddingCacheKey('m', 'q', 1)).toBe(makeEmbeddingCacheKey('m', 'q', 1));
  });

  it('索引版本不同则键不同', () => {
    expect(makeEmbeddingCacheKey('m', 'q', 1)).not.toBe(makeEmbeddingCacheKey('m', 'q', 2));
  });

  it('未传版本保持与版本 0 兼容', () => {
    expect(makeEmbeddingCacheKey('m', 'q')).toBe(makeEmbeddingCacheKey('m', 'q', 0));
  });
});

describe('BoundedLruCache 有界性', () => {
  it('超出上限淘汰最久未使用项', () => {
    const cache = new BoundedLruCache<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.size).toBe(2);
  });
});

describe('EmbeddingService 查询缓存随索引版本失效', () => {
  beforeEach(() => {
    embeddingQueryCache.clear();
    jest.clearAllMocks();
    mockState.registered = true;
  });

  it('同版本命中缓存不重复向量化', async () => {
    await EmbeddingService.generateEmbedding('local-embedding/qwen', '查询', { indexVersion: 1 });
    await EmbeddingService.generateEmbedding('local-embedding/qwen', '查询', { indexVersion: 1 });
    expect(embedTexts).toHaveBeenCalledTimes(1);
  });

  it('索引版本变化后重新向量化', async () => {
    await EmbeddingService.generateEmbedding('local-embedding/qwen', '查询', { indexVersion: 1 });
    await EmbeddingService.generateEmbedding('local-embedding/qwen', '查询', { indexVersion: 2 });
    expect(embedTexts).toHaveBeenCalledTimes(2);
  });
});
