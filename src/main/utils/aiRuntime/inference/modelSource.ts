// 下载镜像源定义
// HuggingFace 和 ModelScope 镜像都暴露 HF 兼容的 `/<repo>/resolve/<revision>/<file>` 路由
// 一份镜像表供两个消费者使用：
//   - transformers.js（embedding / 语音）使用 {remoteHost, remotePathTemplate, revision} 三元组
//   - OCR 下载服务通过 resolveModelFileUrl 构建显式 URL
// 自定义镜像（设置面板 hfMirror）优先于内置源，失败后按区域顺序回退

import type { InferenceModelSource } from './inferenceProtocol'
import { getLocalModelsSettings } from './localModelSettings'
import { isInChina } from './regionUtils'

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

// 读取自定义镜像地址（未配置返回空串）
export function customHfMirror(): string {
  return getLocalModelsSettings().hfMirror
}

// 用自定义镜像构造 HF 兼容下载 URL
function resolveCustomMirrorUrl(mirror: string, repo: string, file: string): string {
  return `${mirror}/${repo}/resolve/main/${file}`
}

/**
 * 模型文件的镜像候选 URL 列表（按优先级）
 * 自定义镜像优先，其次按区域排布内置源，去重
 */
export function modelFileUrls(repo: string, file: string): string[] {
  const urls: string[] = []
  const mirror = customHfMirror()
  if (mirror) urls.push(resolveCustomMirrorUrl(mirror, repo, file))
  for (const id of modelSourceOrder(isInChina())) {
    urls.push(resolveModelFileUrl(id, repo, file))
  }
  return [...new Set(urls)]
}

/**
 * transformers.js 模型源候选列表（按优先级）
 * 自定义镜像优先，其次按区域排布内置源，去重
 */
export function modelSourceCandidates(): InferenceModelSource[] {
  const candidates: InferenceModelSource[] = []
  const mirror = customHfMirror()
  if (mirror) {
    candidates.push({ remoteHost: mirror, remotePathTemplate: '{model}/resolve/{revision}', revision: 'main' })
  }
  for (const id of modelSourceOrder(isInChina())) {
    candidates.push(SOURCES[id])
  }
  // info 按 remoteHost 去重，保持优先级顺序
  const seen = new Set<string>()
  const unique: InferenceModelSource[] = []
  for (const source of candidates) {
    if (seen.has(source.remoteHost)) continue
    seen.add(source.remoteHost)
    unique.push(source)
  }
  return unique
}

// 当前推理使用的模型源（自定义镜像优先，否则按区域）
export function currentModelSource(): InferenceModelSource {
  return modelSourceCandidates()[0]
}

// info 已知 HF 兼容主机集合（含自定义镜像）
function isKnownModelHost(host: string): boolean {
  const known = ['huggingface.co', 'hf.co', 'www.modelscope.cn']
  return known.includes(host) || host === customHfMirror().replace(/^https?:\/\//, '')
}

// info 从 HF/ModelScope 兼容 URL 提取 repo 与文件路径
function parseModelFileUrl(url: string): { repo: string; file: string } | null {
  try {
    const parsed = new URL(url)
    if (!isKnownModelHost(parsed.host)) return null
    const segments = parsed.pathname.replace(/^\/+/, '').split('/')
    // info ModelScope 前缀 models/ 需剥除
    if (segments[0] === 'models') segments.shift()
    const resolveIndex = segments.indexOf('resolve')
    if (resolveIndex <= 0 || segments.length <= resolveIndex + 1) return null
    const repo = segments.slice(0, resolveIndex).join('/')
    const file = segments.slice(resolveIndex + 2).join('/')
    if (!repo || !file) return null
    return { repo, file }
  } catch {
    return null
  }
}

/**
 * 给定模型文件 URL，返回所有镜像候选（自身优先，其余按区域顺序）
 * 供可续传 fetch 在单源失败后自动切换镜像
 */
export function mirrorUrlCandidates(url: string): string[] {
  const parsed = parseModelFileUrl(url)
  if (!parsed) return [url]
  return modelFileUrls(parsed.repo, parsed.file)
}
