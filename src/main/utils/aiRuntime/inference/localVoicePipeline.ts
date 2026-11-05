// info 本地语音模型 pipeline 加载与缓存
// info 下载即加载：首次初始化触发权重下载，成功后实例驻留内存供推理线复用
// info 下载走可续传 fetch：自动重试、断点续传，边车文件存于缓存目录 .resume

import path from 'node:path'

import type { AutomaticSpeechRecognitionPipeline, TextToAudioPipeline } from '@huggingface/transformers'

import {
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
  type LocalSttTier,
  type LocalTtsModelId,
} from '../../../../shared/ide/localVoiceModels'
import { currentModelSource, mirrorUrlCandidates } from './modelSource'
import { clearResumeParts, createResumableFetch } from './resilientDownload'

// info transformers 进度事件结构
interface TransformersProgress {
  status?: string
  file?: string
  loaded?: number
  total?: number
  progress?: number
}

// info 下载进度回调
export type VoiceProgressHandler = (payload: {
  status: string
  percent: number
  loaded?: number
  total?: number
  file?: string
}) => void

// info 缓存键：模型种类 + 模型标识 + 下载源
function pipelineKey(kind: 'stt' | 'tts', modelId: string, mirror: string): string {
  return `${kind}:${modelId}:${mirror}`
}

// info 已加载 pipeline 实例
const pipelines = new Map<string, AutomaticSpeechRecognitionPipeline | TextToAudioPipeline>()

// info 加载中的 pipeline，避免并发重复初始化
const inflight = new Map<string, Promise<AutomaticSpeechRecognitionPipeline | TextToAudioPipeline>>()

// info 记录已上报进度的文件，未知总大小时按文件数递增
function createProgressReporter(onProgress: VoiceProgressHandler): (info: TransformersProgress) => void {
  const seenFiles = new Set<string>()
  return (info) => {
    if (info.status === 'progress' && typeof info.file === 'string') {
      seenFiles.add(info.file)
    }
    let percent = 0
    if (info.status === 'progress_total' && typeof info.progress === 'number') {
      percent = info.progress
    } else if (typeof info.total === 'number' && info.total > 0) {
      percent = ((info.loaded ?? 0) / info.total) * 100
    } else if (typeof info.progress === 'number') {
      percent = info.progress
    } else if (seenFiles.size > 0) {
      percent = Math.min(95, seenFiles.size * 10)
    }
    onProgress({
      status: 'downloading',
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      loaded: info.loaded,
      total: info.total,
      file: info.file,
    })
  }
}

// info 语音模型续传边车目录
function resumePartDir(cacheDir: string): string {
  return path.join(cacheDir, '.resume')
}

// info 配置 transformers 运行环境（缓存目录、下载源与可续传 fetch）
async function prepareEnv(cacheDir: string, mirror: string): Promise<{
  pipeline: typeof import('@huggingface/transformers').pipeline
  AutoModel: typeof import('@huggingface/transformers').AutoModel
}> {
  const transformers = await import('@huggingface/transformers')
  const { env } = transformers
  env.allowRemoteModels = true
  env.cacheDir = cacheDir
  env.remoteHost = mirror
  // info 可续传 fetch：自动重试 + Range 断点续传 + 镜像候选切换（HF/ModelScope/自定义镜像互备）
  env.fetch = createResumableFetch({ partDir: resumePartDir(cacheDir), mirrorUrls: mirrorUrlCandidates })
  return { pipeline: transformers.pipeline, AutoModel: transformers.AutoModel }
}

// info 加载 STT pipeline
export async function loadSttPipeline(params: {
  tier: LocalSttTier
  cacheDir: string
  progress: VoiceProgressHandler
  signal: AbortSignal
}): Promise<AutomaticSpeechRecognitionPipeline> {
  const spec = LOCAL_STT_MODELS[params.tier]
  const host = currentModelSource().remoteHost
  const key = pipelineKey('stt', params.tier, host)
  const cached = pipelines.get(key)
  if (cached) return cached as AutomaticSpeechRecognitionPipeline
  const pending = inflight.get(key)
  if (pending) return (await pending) as AutomaticSpeechRecognitionPipeline

  const task = (async () => {
    const { pipeline } = await prepareEnv(params.cacheDir, host)
    const report = createProgressReporter(params.progress)
    const pipe = await pipeline('automatic-speech-recognition', spec.repo, {
      dtype: spec.dtype,
      cache_dir: params.cacheDir,
      progress_callback: (info: TransformersProgress) => {
        if (params.signal.aborted) throw new Error('download cancelled')
        report(info)
      },
    })
    if (params.signal.aborted) throw new Error('download cancelled')
    return pipe
  })()

  inflight.set(key, task)
  try {
    const pipe = await task
    pipelines.set(key, pipe)
    return pipe as AutomaticSpeechRecognitionPipeline
  } finally {
    inflight.delete(key)
  }
}

// info 加载 TTS pipeline（speecht5 需同步拉取声码器伴随仓库）
export async function loadTtsPipeline(params: {
  id: LocalTtsModelId
  cacheDir: string
  progress: VoiceProgressHandler
  signal: AbortSignal
}): Promise<TextToAudioPipeline> {
  const spec = LOCAL_TTS_MODELS[params.id]
  const host = currentModelSource().remoteHost
  const key = pipelineKey('tts', params.id, host)
  const cached = pipelines.get(key)
  if (cached) return cached as TextToAudioPipeline
  const pending = inflight.get(key)
  if (pending) return (await pending) as TextToAudioPipeline

  const task = (async () => {
    const { pipeline, AutoModel } = await prepareEnv(params.cacheDir, host)
    const report = createProgressReporter(params.progress)
    const progressCallback = (info: TransformersProgress): void => {
      if (params.signal.aborted) throw new Error('download cancelled')
      report(info)
    }
    const pipe = await pipeline('text-to-audio', spec.repo, {
      dtype: 'fp32',
      cache_dir: params.cacheDir,
      progress_callback: progressCallback,
    })
    if (spec.companionRepo) {
      const vocoder = await AutoModel.from_pretrained(spec.companionRepo, {
        dtype: 'fp32',
        cache_dir: params.cacheDir,
        progress_callback: progressCallback,
      })
      pipe.vocoder = vocoder
    }
    if (params.signal.aborted) throw new Error('download cancelled')
    return pipe
  })()

  inflight.set(key, task)
  try {
    const pipe = await task
    pipelines.set(key, pipe)
    return pipe as TextToAudioPipeline
  } finally {
    inflight.delete(key)
  }
}

// info 读取已缓存的 STT pipeline
export function peekSttPipeline(tier: LocalSttTier): AutomaticSpeechRecognitionPipeline | undefined {
  return pipelines.get(pipelineKey('stt', tier, currentModelSource().remoteHost)) as
    | AutomaticSpeechRecognitionPipeline
    | undefined
}

// info 读取已缓存的 TTS pipeline
export function peekTtsPipeline(id: LocalTtsModelId): TextToAudioPipeline | undefined {
  return pipelines.get(pipelineKey('tts', id, currentModelSource().remoteHost)) as TextToAudioPipeline | undefined
}

// info 卸载并清理 pipeline 缓存
export async function disposeVoicePipelines(kind?: 'stt' | 'tts'): Promise<void> {
  const keys = [...pipelines.keys()].filter((key) => !kind || key.startsWith(`${kind}:`))
  for (const key of keys) {
    const pipe = pipelines.get(key)
    pipelines.delete(key)
    try {
      await pipe?.dispose()
    } catch {
      // info 释放失败不阻断删除流程
    }
  }
}

// info 清理语音模型续传边车目录
export async function clearVoiceResumeParts(modelsDir: string): Promise<void> {
  await clearResumeParts(path.join(modelsDir, '.resume'))
}
