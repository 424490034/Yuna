// info 本地 Embedding Provider 重启后惰性注册测试
// info 覆盖应用重启后知识库写入前补齐 Provider Extension 注册的路径

const mockState = { registered: false };

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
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
  initializeAiHelper: jest.fn(() => {
    mockState.registered = true;
  }),
}));

jest.mock('../../../../aiHelper/aiCore/core/providers', () => ({
  extensionRegistry: {
    has: jest.fn(() => mockState.registered),
  },
}));

jest.mock('../../../../aiRuntime/inference/localEmbeddingProvider', () => ({
  embedTexts: jest.fn(async () => [[0.25, 0.5, 0.75]]),
}));

import { initializeAiHelper } from '../../../../aiHelper/ai/integration';
import { embedTexts } from '../../../../aiRuntime/inference/localEmbeddingProvider';
import { EmbeddingService } from '../EmbeddingService';

describe('EmbeddingService local registration', () => {
  beforeEach(() => {
    mockState.registered = false;
    jest.clearAllMocks();
  });

  it('应用重启后先生成 Provider 注册再执行本地嵌入', async () => {
    const vector = await EmbeddingService.generateEmbedding(
      'local-embedding/qwen3-embedding-0.6b-onnx',
      'hello local embedding',
    );

    expect(initializeAiHelper).toHaveBeenCalledTimes(1);
    expect(embedTexts).toHaveBeenCalledWith(['hello local embedding']);
    expect(vector).toEqual([0.25, 0.5, 0.75]);
  });
});
