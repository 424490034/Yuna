// info Embedding 模型预取
// info 在主进程经下载中心拉取 transformers.js 所需文件，worker 仅从本地缓存加载

import fs from 'node:fs'
import path from 'node:path'

import type { InferenceModelSource } from './inferenceProtocol'
import { EMBEDDING_MODELS_DIR } from './localModelPaths'
import { modelFileUrls } from './modelSource'
import { downloadToFile, type DownloadProgressInfo } from './resilientDownload'
import {
  createDownloadGroup,
  getDownloadGroup,
} from '../downloadCenter/downloadGroup'

/** 模型仓库 */
const MODEL_REPO = 'onnx-community/Qwen3-Embedding-0.6B-ONNX'

/** 需要预取的文件与权重 */
const MODEL_FILES: ReadonlyArray<{ file: string; weight: number }> = [
  { file: 'config.json', weight: 0.01 },
  { file: 'tokenizer_config.json', weight: 0.01 },
  { file: 'tokenizer.json', weight: 0.03 },
  { file: 'onnx/model_quantized.onnx', weight: 0.95 },
]

/** 预取进度回调 */
export type EmbeddingPrefetchProgress = (percent: number) => void

/** 解析缓存目录 */
function cacheDirFor(source: InferenceModelSource): string {
  return path.join(EMBEDDING_MODELS_DIR, ...MODEL_REPO.split('/'), source.revision)
}

/**
 * 预取 Embedding 模型文件到 transformers 缓存目录
 * @param source 模型源
 * @param signal 取消信号
 * @param onProgress 进度回调（0-100）
 */
export async function prefetchEmbeddingModel(
  source: InferenceModelSource,
  signal: AbortSignal,
  onProgress?: EmbeddingPrefetchProgress,
): Promise<void> {
  const cacheDir = cacheDirFor(source)
  const totalWeight = MODEL_FILES.reduce((sum, item) => sum + item.weight, 0)
  // 外层已有批次时沿用，独立预取时创建 Embedding 批次
  const group =
    getDownloadGroup() ??
    createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.embedding',
      title: '本地 Embedding 模型下载',
    })
  let doneWeight = 0

  for (const item of MODEL_FILES) {
    if (signal.aborted) throw new Error('download cancelled')
    const dest = path.join(cacheDir, ...item.file.split('/'))
    // eslint-disable-next-line no-await-in-loop
    await downloadToFile({
      urls: modelFileUrls(MODEL_REPO, item.file),
      dest,
      signal,
      minBytes: item.file.endsWith('.json') ? 64 : 1024,
      source: 'ide.local-model.embedding',
      group,
      requireDownloadCenter: true,
      onProgress: (progress: DownloadProgressInfo) => {
        const fraction = progress.total ? progress.loaded / progress.total : 0
        onProgress?.(Math.round(((doneWeight + item.weight * fraction) / totalWeight) * 100))
      },
    })
    doneWeight += item.weight
    onProgress?.(Math.round((doneWeight / totalWeight) * 100))
  }

  // info transformers 兼容旧布局：仓库根目录也保留一份 config.json
  const rootConfig = path.join(EMBEDDING_MODELS_DIR, ...MODEL_REPO.split('/'), 'config.json')
  await fs.promises.mkdir(path.dirname(rootConfig), { recursive: true })
  await fs.promises.copyFile(path.join(cacheDir, 'config.json'), rootConfig)
}
