/**
 * @jest-environment node
 */
// info 嵌入服务批量生成单测：分批请求、有界并发、顺序保持与插桩性能冒烟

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

// info 取首字符编码作为可区分向量，便于验证结果顺序
const embedByFirstChar = async (texts: string[]): Promise<number[][]> =>
  texts.map((text) => [text.charCodeAt(0), text.length]);

describe('EmbeddingService.generateEmbeddings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.registered = true;
    (embedTexts as jest.Mock).mockImplementation(embedByFirstChar);
  });

  it('按条数上限分批请求并保持结果对齐', async () => {
    const texts = ['a1', 'b2', 'c3', 'd4', 'e5'];

    const vectors = await EmbeddingService.generateEmbeddings('local-embedding/qwen', texts, {
      maxBatchTokens: 100,
      maxBatchItems: 2,
      concurrency: 1,
    });

    // info 5 条按每批 2 条切分 → 3 次请求，批量大小依次为 2/2/1
    expect(embedTexts).toHaveBeenCalledTimes(3);
    const callSizes = (embedTexts as jest.Mock).mock.calls.map(
      (call: unknown[]) => (call[0] as string[]).length,
    );
    expect(callSizes).toEqual([2, 2, 1]);

    // info 结果与输入顺序严格一致
    expect(vectors.map((vector) => vector?.[0])).toEqual(
      texts.map((text) => text.charCodeAt(0)),
    );
  });

  it('按 token 预算分批（同条数上限下预算更小批次更多）', async () => {
    const texts = Array.from({ length: 6 }, () => 'abcd');

    await EmbeddingService.generateEmbeddings('local-embedding/qwen', texts, {
      maxBatchTokens: 2,
      maxBatchItems: 100,
      concurrency: 1,
    });

    // info 每条 1 token，预算 2 → 每批 2 条 → 3 次请求
    expect(embedTexts).toHaveBeenCalledTimes(3);
  });

  it('有界并发且插桩并发峰值不超过上限（性能冒烟）', async () => {
    // info 记录并发峰值与请求耗时
    let active = 0;
    let peak = 0;
    (embedTexts as jest.Mock).mockImplementation(async (texts: string[]) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 3));
      active -= 1;
      return texts.map((text) => [text.length]);
    });

    const texts = Array.from({ length: 12 }, () => 'abcd');
    const startedAt = Date.now();
    const vectors = await EmbeddingService.generateEmbeddings('local-embedding/qwen', texts, {
      maxBatchTokens: 100,
      maxBatchItems: 2,
      concurrency: 2,
    });
    const elapsed = Date.now() - startedAt;

    // info 12 条 / 每批 2 条 → 6 次请求
    expect(embedTexts).toHaveBeenCalledTimes(6);
    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBeGreaterThan(1);
    expect(vectors).toHaveLength(12);
    expect(elapsed).toBeLessThan(1000);
  });

  it('未注册本地 provider 时返回全空且不请求', async () => {
    mockState.registered = false;

    const vectors = await EmbeddingService.generateEmbeddings('local-embedding/qwen', ['x', 'y']);

    expect(vectors).toEqual([null, null]);
    expect(embedTexts).not.toHaveBeenCalled();
  });

  it('空输入直接返回空数组', async () => {
    expect(await EmbeddingService.generateEmbeddings('local-embedding/qwen', [])).toEqual([]);
    expect(embedTexts).not.toHaveBeenCalled();
  });
});
