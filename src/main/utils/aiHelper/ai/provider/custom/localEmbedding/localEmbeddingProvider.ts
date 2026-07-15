// info 本地 Embedding AI SDK ProviderV3 适配器
// info  localEmbeddingProvider.ts 实现
// info 仅在下载完成后通过 extensionRegistry 注册，使本地模型在知识库中可选

import type {
  EmbeddingModelV3,
  ImageModelV3,
  LanguageModelV3,
  ProviderV3,
} from '@ai-sdk/provider';
import { LOCAL_EMBEDDING_PROVIDER_ID } from '../../../../../../../shared/localEmbeddingConstants';
import { embedTexts } from '../../../../../aiRuntime/inference/localEmbeddingProvider';

/**
 * EmbeddingModelV3 适配器
 * 包装本地 ONNX 推理（transformers.js）为 AI SDK 兼容接口
 */
class LocalEmbeddingModel implements EmbeddingModelV3 {
  readonly specificationVersion = 'v3';
  readonly provider = LOCAL_EMBEDDING_PROVIDER_ID;
  readonly modelId: string;
  readonly maxEmbeddingsPerCall = 2048;
  readonly supportsParallelCalls = false;

  constructor(modelId: string) {
    this.modelId = modelId;
  }

  async doEmbed(
    options: Parameters<EmbeddingModelV3['doEmbed']>[0],
  ): Promise<Awaited<ReturnType<EmbeddingModelV3['doEmbed']>>> {
    const embeddings = await embedTexts(options.values, options.abortSignal);
    return { embeddings, warnings: [] };
  }
}

/**
 * 创建本地 Embedding ProviderV3
 * 仅支持 textEmbeddingModel，languageModel 和 imageModel 抛出错误
 */
export function createLocalEmbeddingProvider(
  _settings?: Record<string, unknown>,
): ProviderV3 {
  const embeddingModel = (modelId: string): EmbeddingModelV3 =>
    new LocalEmbeddingModel(modelId);
  const unsupported = (capability: string) => (): never => {
    throw new Error(
      `local-embedding provider only supports text embeddings, not ${capability}`,
    );
  };

  return {
    specificationVersion: 'v3',
    embeddingModel,
    textEmbeddingModel: embeddingModel,
    languageModel: unsupported('language models') as (
      modelId: string,
    ) => LanguageModelV3,
    imageModel: unsupported('image models') as (
      modelId: string,
    ) => ImageModelV3,
  };
}
