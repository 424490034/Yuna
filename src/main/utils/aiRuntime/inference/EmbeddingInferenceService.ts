import path from 'node:path'

import { app } from 'electron'
import type { InferenceModelSource } from './inferenceProtocol'
import type { InferenceProgress } from './InferenceServiceBase'
import { InferenceServiceBase } from './InferenceServiceBase'

/**
 * 本地 Embedding 推理服务
 * 在独立 Worker 中运行 transformers.js / Qwen3-Embedding 推理
 */
class EmbeddingInferenceService extends InferenceServiceBase {
  constructor() {
    super('embedding')
  }

  // Embedding Worker 缓存 transformers.js 权重到此目录
  protected override workerCacheDir(): string {
    return path.join(app.getPath('userData'), 'local-models', 'embedding', 'models')
  }

  // 在主线程外对文本进行 Embedding
  async embed(
    texts: string[],
    source: InferenceModelSource,
    modelRepo: string,
    dtype: string,
    signal?: AbortSignal,
  ): Promise<number[][]> {
    const result = await this.send({ type: 'embedding.embed', modelRepo, dtype, source, texts }, { signal })
    return result.embeddings ?? []
  }

  // 下载/加载 Embedding 模型，报告进度
  async loadEmbedding(
    source: InferenceModelSource,
    modelRepo: string,
    dtype: string,
    onProgress?: (p: InferenceProgress) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.send({ type: 'embedding.load', modelRepo, dtype, source }, { onProgress, signal })
  }

  // 通过 pipeline 自身 tokenizer 计算 token 数量
  async countTokens(
    texts: string[],
    source: InferenceModelSource,
    modelRepo: string,
    dtype: string,
    signal?: AbortSignal,
  ): Promise<number[]> {
    const result = await this.send({ type: 'embedding.countTokens', modelRepo, dtype, source, texts }, { signal })
    return result.tokenCounts ?? []
  }
}

export const embeddingInferenceService = new EmbeddingInferenceService()