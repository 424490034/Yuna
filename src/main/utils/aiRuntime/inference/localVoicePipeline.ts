// info 本地语音模型 pipeline 加载与缓存
// info 下载即加载：首次初始化触发权重下载，成功后实例驻留内存供推理线复用
// info 下载走可续传 fetch：自动重试、断点续传，边车文件存于缓存目录 .resume
// info TTS 后端：transformers 原生 pipeline（MMS）、Kokoro 神经语音与 GPT-SoVITS 本地服务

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
import { createAria2Fetch } from '../downloadCenter/aria2Fetch'
import {
  createDownloadGroup,
  getDownloadGroup,
} from '../downloadCenter/downloadGroup'
import { downloadFetch } from './downloadFetch'
import { loadKokoroTtsPipeline } from './kokoroPipeline'
import { disposePiperSessions, loadPiperTtsPipeline } from './piperTtsPipeline'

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
  /** 实时速度（字节/秒），与下载中心同口径 */
  bytesPerSecond?: number
  /** 预计剩余秒数，与下载中心同口径 */
  etaSeconds?: number
}) => void

// info TTS 可调用 pipeline
export type TtsPipelineCallable = (
  text: string,
  options?: Record<string, unknown>,
) => Promise<unknown>

// info 缓存键：模型种类 + 模型标识 + 下载源
function pipelineKey(kind: 'stt' | 'tts', modelId: string, mirror: string): string {
  return `${kind}:${modelId}:${mirror}`
}

// info 已加载 pipeline 实例
const pipelines = new Map<string, AutomaticSpeechRecognitionPipeline | TtsPipelineCallable>()

// info 加载中的 pipeline，避免并发重复初始化
const inflight = new Map<string, Promise<AutomaticSpeechRecognitionPipeline | TtsPipelineCallable>>()

// info 记录已上报进度的文件，未知总大小时按文件数递增
function createProgressReporter(onProgress: VoiceProgressHandler): (info: TransformersProgress) => void {
  const seenFiles = new Set<string>()
  // info 速度采样（与下载中心同一进度口径）
  let lastLoaded = 0
  let lastAt = Date.now()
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
    const loaded = info.loaded ?? 0
    const now = Date.now()
    const elapsed = (now - lastAt) / 1000
    const bytesPerSecond =
      elapsed > 0 && loaded > lastLoaded ? Math.round((loaded - lastLoaded) / elapsed) : undefined
    if (loaded >= lastLoaded) {
      lastLoaded = loaded
      lastAt = now
    }
    const total = info.total
    const etaSeconds =
      bytesPerSecond && total && total > loaded
        ? Math.max(0, Math.round((total - loaded) / bytesPerSecond))
        : undefined
    onProgress({
      status: 'downloading',
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      loaded: info.loaded,
      total,
      bytesPerSecond,
      etaSeconds,
      file: info.file,
    })
  }
}

// info 语音模型续传边车目录
function resumePartDir(cacheDir: string): string {
  return path.join(cacheDir, '.resume')
}

// info 配置 transformers 运行环境（缓存目录、下载源与可续传 fetch）
async function prepareEnv(cacheDir: string, mirror: string, source: 'ide.local-model.stt' | 'ide.local-model.tts'): Promise<{
  pipeline: typeof import('@huggingface/transformers').pipeline
  AutoModel: typeof import('@huggingface/transformers').AutoModel
}> {
  const transformers = await import('@huggingface/transformers')
  const { env } = transformers
  env.allowRemoteModels = true
  env.cacheDir = cacheDir
  env.remoteHost = mirror
  // 外层已有批次时沿用，独立加载时创建语音模型批次
  const group =
    getDownloadGroup() ??
    createDownloadGroup({
      kind: 'local-model',
      source,
      title:
        source === 'ide.local-model.stt'
          ? '本地 STT 模型下载'
          : '本地 TTS 模型下载',
    })
  // info 下载层 fetch：自动重试 + Range 续传 + 镜像候选切换（HF/ModelScope/自定义镜像互联）
  env.fetch = createResumableFetch({
    partDir: resumePartDir(cacheDir),
    mirrorUrls: mirrorUrlCandidates,
    // info 文件名沿用下载中心任务命名，便于失败后直连
    fetchImpl: createAria2Fetch(downloadFetch, { source, group, requireDownloadCenter: true }),
  })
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
    const { pipeline } = await prepareEnv(params.cacheDir, host, 'ide.local-model.stt')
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
    return pipe as unknown as AutomaticSpeechRecognitionPipeline
  })()

  inflight.set(key, task)
  try {
    const pipe = await task
    pipelines.set(key, pipe)
    return pipe
  } finally {
    inflight.delete(key)
  }
}

// info 加载 transformers 原生 TTS pipeline（VITS/MMS）
async function loadTransformersTts(params: {
  id: LocalTtsModelId
  cacheDir: string
  progress: VoiceProgressHandler
  signal: AbortSignal
}): Promise<TtsPipelineCallable> {
  const spec = LOCAL_TTS_MODELS[params.id]
  const host = currentModelSource().remoteHost
  const { pipeline } = await prepareEnv(params.cacheDir, host, 'ide.local-model.tts')
  const report = createProgressReporter(params.progress)
  const progressCallback = (info: TransformersProgress): void => {
    if (params.signal.aborted) throw new Error('download cancelled')
    report(info)
  }
  /** 按精度加载（fp32 优先，仓库仅提供量化权重时回退 q8） */
  const load = (dtype: 'fp32' | 'q8'): Promise<TextToAudioPipeline> =>
    pipeline('text-to-audio', spec.repo, {
      dtype,
      cache_dir: params.cacheDir,
      progress_callback: progressCallback,
    }) as Promise<TextToAudioPipeline>
  let pipe: TextToAudioPipeline
  try {
    pipe = await load('fp32')
  } catch (error) {
    if (params.signal.aborted) {
      throw error
    }
    pipe = await load('q8')
  }
  if (params.signal.aborted) throw new Error('download cancelled')
  return pipe as unknown as TtsPipelineCallable
}

// info 加载 TTS pipeline
export async function loadTtsPipeline(params: {
  id: LocalTtsModelId
  cacheDir: string
  progress: VoiceProgressHandler
  signal: AbortSignal
}): Promise<TtsPipelineCallable> {
  const host = currentModelSource().remoteHost
  const key = pipelineKey('tts', params.id, host)
  const cached = pipelines.get(key)
  if (cached) return cached as TtsPipelineCallable
  const pending = inflight.get(key)
  if (pending) return (await pending) as TtsPipelineCallable

  const spec = LOCAL_TTS_MODELS[params.id]
  // info Kokoro/Piper 走独立运行时；dsh 系后端不经 transformers pipeline（本地 sherpa/云端 HTTP）
  if (spec.backend === 'dsh' || spec.backend === 'dsh-cloud') {
    throw new Error(`TTS backend ${spec.backend} has no transformers pipeline`)
  }
  // info Kokoro/Piper 走独立运行时，其余后端复用 transformers 原生 pipeline
  const task =
    spec.backend === 'kokoro'
      ? loadKokoroTtsPipeline(params)
      : spec.backend === 'piper'
        ? loadPiperTtsPipeline(params)
        : loadTransformersTts(params)

  inflight.set(key, task)
  try {
    const pipe = await task
    pipelines.set(key, pipe)
    return pipe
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
export function peekTtsPipeline(id: LocalTtsModelId): TtsPipelineCallable | undefined {
  return pipelines.get(pipelineKey('tts', id, currentModelSource().remoteHost)) as
    | TtsPipelineCallable
    | undefined
}

// info 卸载并清理 pipeline 缓存
export async function disposeVoicePipelines(kind?: 'stt' | 'tts'): Promise<void> {
  if (!kind || kind === 'tts') {
    disposePiperSessions()
  }
  const keys = [...pipelines.keys()].filter((key) => !kind || key.startsWith(`${kind}:`))
  for (const key of keys) {
    const pipe = pipelines.get(key)
    pipelines.delete(key)
    // info 原生 pipeline 支持 dispose
    const disposable = pipe as { dispose?: () => Promise<void> | void } | undefined
    try {
      await disposable?.dispose?.()
    } catch {
      // info 释放失败不阻断删除流程
    }
  }
}

// info 清理语音模型续传边车目录
export async function clearVoiceResumeParts(modelsDir: string): Promise<void> {
  await clearResumeParts(path.join(modelsDir, '.resume'))
}
