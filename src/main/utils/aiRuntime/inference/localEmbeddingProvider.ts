// 本地 Embedding Provider 适配器

import { LOCAL_MODELS } from './localModelCatalog'
import { defaultModelSourceId, getModelSource } from './modelSource'
import { embeddingInferenceService } from './EmbeddingInferenceService'

// 当前模型源（根据区域选择）
export function currentModelSource() {
  // 简单区域检测
  const inChina = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Shanghai'
  return getModelSource(defaultModelSourceId(inChina))
}

// 在主线程外对文本进行 Embedding
export async function embedTexts(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  if (texts.length === 0) return []
  const { repo, dtype } = LOCAL_MODELS.embedding
  return embeddingInferenceService.embed(texts, currentModelSource(), repo, dtype, signal)
}