// 下载镜像源定义
// HuggingFace 和 ModelScope 镜像都暴露 HF 兼容的 `/<repo>/resolve/<revision>/<file>` 路由
// 一份镜像表供两个消费者使用：
//   - transformers.js（embedding）使用 {remoteHost, remotePathTemplate, revision} 三元组
//   - OCR 下载服务通过 resolveModelFileUrl 构建显式 URL

import type { InferenceModelSource } from './inferenceProtocol'

export type ModelSourceId = 'huggingface' | 'modelscope'

const SOURCES: Record<ModelSourceId, InferenceModelSource> = {
  huggingface: {
    remoteHost: 'https://huggingface.co',
    remotePathTemplate: '{model}/resolve/{revision}',
    revision: 'main',
  },
  modelscope: {
    remoteHost: 'https://www.modelscope.cn',
    remotePathTemplate: 'models/{model}/resolve/{revision}',
    revision: 'master',
  },
}

export function getModelSource(id: ModelSourceId): InferenceModelSource {
  return SOURCES[id]
}

// 中国区默认使用 ModelScope
export function defaultModelSourceId(inChina: boolean): ModelSourceId {
  return inChina ? 'modelscope' : 'huggingface'
}

// 镜像顺序
export function modelSourceOrder(inChina: boolean): ModelSourceId[] {
  return defaultModelSourceId(inChina) === 'modelscope' ? ['modelscope', 'huggingface'] : ['huggingface', 'modelscope']
}

// 构建直接下载 URL
export function resolveModelFileUrl(id: ModelSourceId, repo: string, file: string): string {
  const source = SOURCES[id]
  const repoPath = source.remotePathTemplate.replace('{model}', repo).replace('{revision}', source.revision)
  return `${source.remoteHost}/${repoPath}/${file}`
}