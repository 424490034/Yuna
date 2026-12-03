// 本地 Embedding Provider 适配器

import { LOCAL_MODELS } from './localModelCatalog'
import { currentModelSource } from './modelSource'
import { embeddingInferenceService } from './EmbeddingInferenceService'
import { resolveLocalEmbeddingModelRepo } from './localEmbeddingModelPath'

// 在主线程外对文本进行 Embedding
export async function embedTexts(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  if (texts.length === 0) return []
  const { dtype } = LOCAL_MODELS.embedding
  // info 整合包可能把权重挂在 main/master 快照目录：优先传本地绝对路径，缺失时回退远端 repo
  const repo = resolveLocalEmbeddingModelRepo()
  return embeddingInferenceService.embed(texts, currentModelSource(), repo, dtype, signal)
}

export { currentModelSource }