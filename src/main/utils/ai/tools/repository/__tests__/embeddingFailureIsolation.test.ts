/**
 * @jest-environment node
 */
// info 嵌入批次失败隔离单测：单批重试耗尽只置空该批，不抛错、不触发整体重建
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
  embedTexts: jest.fn(),
}));

import { embedTexts } from '../../../../aiRuntime/inference/localEmbeddingProvider';
import { EmbeddingService } from '../EmbeddingService';

describe('EmbeddingService 单批失败隔离', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.registered = true;
  });

  it('某批重试耗尽后仅该批为空，其余批次照常返回', async () => {
    let callIndex = 0;
    (embedTexts as jest.Mock).mockImplementation(async (texts: string[]) => {
      callIndex += 1;
      // info 第一批的两次尝试均失败，后续批次成功
      if (callIndex <= 2) {
        throw new Error('batch-down');
      }
      return texts.map((text) => [text.length]);
    });

    const texts = ['a', 'bb', 'ccc'];
    const vectors = await EmbeddingService.generateEmbeddings('local-embedding/qwen', texts, {
      maxBatchTokens: 100,
      maxBatchItems: 1,
      concurrency: 1,
      retry: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0, jitterRatio: 0 },
    });

    expect(vectors).toHaveLength(3);
    expect(vectors[0]).toBeNull();
    expect(vectors[1]).toEqual([2]);
    expect(vectors[2]).toEqual([3]);
    // info 第一批 2 次 + 后续 2 批各 1 次
    expect(embedTexts).toHaveBeenCalledTimes(4);
  });

  it('取消信号下不再发起后续批次', async () => {
    const controller = new AbortController();
    (embedTexts as jest.Mock).mockImplementation(async (texts: string[]) => {
      controller.abort();
      return texts.map((text) => [text.length]);
    });

    const vectors = await EmbeddingService.generateEmbeddings('local-embedding/qwen', ['a', 'b'], {
      maxBatchTokens: 100,
      maxBatchItems: 1,
      concurrency: 1,
      signal: controller.signal,
      retry: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0, jitterRatio: 0 },
    });

    expect(vectors).toHaveLength(2);
    expect(embedTexts).toHaveBeenCalledTimes(1);
  });
});
