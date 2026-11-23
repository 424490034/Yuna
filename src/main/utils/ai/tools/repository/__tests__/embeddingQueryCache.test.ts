/**
 * @jest-environment node
 */
// info 查询向量缓存单测：LRU 淘汰、键构造、跨库共享（同模型同文本仅请求一次）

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
  EmbeddingQueryCache,
  embeddingQueryCache,
  makeEmbeddingCacheKey,
} from '../embeddingQueryCache';
import { EmbeddingService } from '../EmbeddingService';

describe('EmbeddingQueryCache', () => {
  it('超过上限时淘汰最久未使用条目', () => {
    const cache = new EmbeddingQueryCache(2);
    cache.set('a', [1]);
    cache.set('b', [2]);
    // info 访问 a 使其成为最近使用，b 转为最久未使用
    expect(cache.get('a')).toEqual([1]);
    cache.set('c', [3]);

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toEqual([1]);
    expect(cache.get('c')).toEqual([3]);
    expect(cache.size).toBe(2);
  });

  it('重复写入同一键不会增长', () => {
    const cache = new EmbeddingQueryCache(2);
    cache.set('a', [1]);
    cache.set('a', [9]);
    expect(cache.size).toBe(1);
    expect(cache.get('a')).toEqual([9]);
  });
});

describe('makeEmbeddingCacheKey', () => {
  it('同模型同文本键一致，不同模型或文本键不同', () => {
    expect(makeEmbeddingCacheKey('m1', 'hello')).toBe(makeEmbeddingCacheKey('m1', 'hello'));
    expect(makeEmbeddingCacheKey('m1', 'hello')).not.toBe(makeEmbeddingCacheKey('m2', 'hello'));
    expect(makeEmbeddingCacheKey('m1', 'hello')).not.toBe(makeEmbeddingCacheKey('m1', 'world'));
  });
});

describe('EmbeddingService 查询向量共享', () => {
  beforeEach(() => {
    embeddingQueryCache.clear();
    jest.clearAllMocks();
    mockState.registered = true;
  });

  it('同一模型同一查询跨知识库只请求一次', async () => {
    // info 模拟两个知识库共用同一嵌入模型、执行同一条查询
    const first = await EmbeddingService.generateEmbedding('local-embedding/qwen', '共享查询');
    const second = await EmbeddingService.generateEmbedding('local-embedding/qwen', '共享查询');

    expect(embedTexts).toHaveBeenCalledTimes(1);
    expect(first).toEqual([0.1, 0.2, 0.3]);
    expect(second).toEqual(first);
  });

  it('不同模型不共享缓存', async () => {
    await EmbeddingService.generateEmbedding('local-embedding/qwen', '查询');
    await EmbeddingService.generateEmbedding('local-embedding/other', '查询');

    expect(embedTexts).toHaveBeenCalledTimes(2);
  });

  it('返回副本，外部修改不污染缓存', async () => {
    const first = await EmbeddingService.generateEmbedding('local-embedding/qwen', '查询');
    first![0] = 999;

    const second = await EmbeddingService.generateEmbedding('local-embedding/qwen', '查询');
    expect(second).toEqual([0.1, 0.2, 0.3]);
    expect(embedTexts).toHaveBeenCalledTimes(1);
  });
});
