// info 本地 Embedding Chunk Token 限制精炼
// info 在使用本地 Embedding 模型时，对已分块的文本进行 token 计数感知的精炼
// info 参考 cherry-studio src/main/features/knowledge/utils/indexing/localEmbeddingTokenLimit.ts

import {
  LOCAL_EMBEDDING_MAX_INPUT_TOKENS,
  LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS,
} from '../../../../../shared/localEmbeddingLimits'
import type { AIKnowledgeModel } from '../../../nodeServer/types/ai/knowledgeType'
import type { TextChunk } from './TextChunker'
import { refineChunksByTokenLimit } from './tokenLimit'

type CountTokens = (text: string) => Promise<number>

/**
 * 获取本地 Embedding 模型的 Token 计数器
 * 通过 Worker 中已加载的 pipeline 计算 token 数（主线程不直接引入 transformers）
 */
async function getLocalEmbeddingTokenCounter(): Promise<CountTokens> {
  const { embeddingInferenceService } = await import('../../../../utils/aiRuntime/inference/EmbeddingInferenceService')
  const { currentModelSource } = await import('../../../../utils/aiRuntime/inference/localEmbeddingProvider')

  const source = await currentModelSource()
  return async (text: string) => {
    const [count] = await embeddingInferenceService.countTokens(
      [text],
      source,
      'onnx-community/Qwen3-Embedding-0.6B-ONNX',
      'q8',
    )
    return count
  }
}

/**
 * 对已分块的文本进行本地 Embedding Token 限制精炼
 * @param base 知识库配置
 * @param contentText 原始文本内容
 * @param chunks 已分块结果
 * @returns 精炼后的分块结果
 */
export async function refineLocalEmbeddingChunks(
  base: Pick<AIKnowledgeModel, 'chunkSize' | 'chunkOverlap'>,
  contentText: string,
  chunks: TextChunk[],
): Promise<TextChunk[]> {
  if (chunks.length === 0) return chunks

  const countTokens = await getLocalEmbeddingTokenCounter()
  const maxTokens = Math.min(base.chunkSize, LOCAL_EMBEDDING_MAX_INPUT_TOKENS)
  const overlapTokens = Math.min(
    base.chunkOverlap,
    LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS,
    maxTokens - 1,
  )

  return refineChunksByTokenLimit(contentText, chunks, {
    maxTokens,
    overlapTokens,
    countTokens,
  })
}
