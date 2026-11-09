// info 本地语音模型 pipeline 加载与缓存
// info 下载即加载：首次初始化触发权重下载，成功后实例驻留内存供推理线复用
// info 下载走可续传 fetch：自动重试、断点续传，边车文件存于缓存目录 .resume
// info TTS 双后端：transformers 原生 pipeline（VITS/MMS）与 kokoro-js（Kokoro 中文）

import path from 'node:path'

import type { AutomaticSpeechRecognitionPipeline, TextToAudioPipeline } from '@huggingface/transformers'

import {
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
  type LocalSttTier,
  type LocalTtsModelId,
} from '../../../../shared/ide/localVoiceModels'
import { aiLogger } from '../../logger'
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

// info TTS 可调用 pipeline（transformers 原生或 kokoro-js 适配后）
export type TtsPipelineCallable = (
  text: string,
  options?: Record<string, unknown>,
) => Promise<unknown>

// info kokoro-js 模型实例形状（仅声明本仓库使用到的成员）
interface KokoroTtsInstance {
  generate: (text: string, options?: { voice?: string; speed?: number }) => Promise<unknown>
}

// info kokoro-js 模块形状
interface KokoroModule {
  KokoroTTS: {
    from_pretrained: (
      modelId: string,
      options: {
        dtype: 'q8' | 'fp32'
        device: 'cpu'
        progress_callback: (info: TransformersProgress) => void
      },
    ) => Promise<KokoroTtsInstance>
  }
}

// info 缓存键：模型种类 + 模型标识 + 下载源
function pipelineKey(kind: 'stt' | 'tts', modelId: string, mirror: string): string {
  return `${kind}:${modelId}:${mirror}`
}

// info 已加载 pipeline 实例
const pipelines = new Map<string, AutomaticSpeechRecognitionPipeline | TtsPipelineCallable>()

// info 已加载 kokoro-js 实例（单独缓存，避免与 transformers pipeline 混用）
const kokoroPipelines = new Map<string, KokoroTtsInstance>()

// info 加载中的 pipeline，避免并发重复初始化
const inflight = new Map<string, Promise<AutomaticSpeechRecognitionPipeline | TtsPipelineCallable>>()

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

// info kokoro-js 嵌套 transformers 环境（v3）可写字段
interface KokoroTransformersEnv {
  allowRemoteModels: boolean
  cacheDir: string | null
  remoteHost: string
  fetch: typeof fetch
}

/**
 * 解析 kokoro-js 自带的嵌套 transformers 环境
 * kokoro-js 依赖 transformers v3，与主树 v4 隔离；仅配置其 env 以复用缓存目录/镜像/续传。
 */
async function resolveKokoroEnv(): Promise<KokoroTransformersEnv | null> {
  try {
    const { createRequire } = await import('node:module')
    const requireFromHere = createRequire(path.join(process.cwd(), 'package.json'))
    const kokoroPath = requireFromHere.resolve('kokoro-js')
    const requireFromKokoro = createRequire(kokoroPath)
    const transformersPath = requireFromKokoro.resolve('@huggingface/transformers')
    // info CJS require 才能拿到 v3 的 env（ESM 命名空间不含 env）
    const nested = requireFromKokoro(transformersPath) as { env?: KokoroTransformersEnv }
    return nested.env ?? null
  } catch (error) {
    // info 解析失败时回落 kokoro-js 默认环境（仍可下载，但不复用自定义镜像）
    aiLogger.warn('[localVoicePipeline] 无法解析 kokoro-js 嵌套 transformers 环境', error)
    return null
  }
}

// info 配置 kokoro-js 嵌套环境（缓存目录、镜像、续传 fetch）
async function prepareKokoroEnv(cacheDir: string, mirror: string): Promise<void> {
  const env = await resolveKokoroEnv()
  if (!env) {
    return
  }
  env.allowRemoteModels = true
  env.cacheDir = cacheDir
  env.remoteHost = mirror
  // info v3 env.fetch 类型声明为 typeof fetch，可续传 fetch 为兼容子集，运行时等价
  env.fetch = createResumableFetch({
    partDir: resumePartDir(cacheDir),
    mirrorUrls: mirrorUrlCandidates,
  }) as unknown as typeof fetch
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
  const { pipeline } = await prepareEnv(params.cacheDir, host)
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

// info 加载 Kokoro pipeline（kokoro-js 独立后端）
async function loadKokoroTts(params: {
  id: LocalTtsModelId
  cacheDir: string
  progress: VoiceProgressHandler
  signal: AbortSignal
}): Promise<TtsPipelineCallable> {
  const spec = LOCAL_TTS_MODELS[params.id]
  const host = currentModelSource().remoteHost
  await prepareKokoroEnv(params.cacheDir, host)
  const kokoro = (await import('kokoro-js')) as unknown as KokoroModule
  const report = createProgressReporter(params.progress)
  /** 按精度加载（fp32 优先，仓库缺 fp32 时回退 q8） */
  const load = (dtype: 'fp32' | 'q8'): Promise<KokoroTtsInstance> =>
    kokoro.KokoroTTS.from_pretrained(spec.repo, {
      dtype,
      device: 'cpu',
      progress_callback: (info) => {
        if (params.signal.aborted) throw new Error('download cancelled')
        report(info)
      },
    })
  // info kokoro-js 内置 transformers v3 使用全局 fetch，需临时替换为 Electron net.fetch 链路（支持系统代理）
  const originalFetch = globalThis.fetch
  const resumableFetch = createResumableFetch({
    partDir: resumePartDir(params.cacheDir),
    mirrorUrls: mirrorUrlCandidates,
  })
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (/^https?:/i.test(url)) {
      return resumableFetch(url, init)
    }
    return originalFetch(input, init)
  }) as typeof fetch
  let tts: KokoroTtsInstance
  try {
    try {
      tts = await load('fp32')
    } catch (error) {
      if (params.signal.aborted) {
        throw error
      }
      tts = await load('q8')
    }
  } finally {
    globalThis.fetch = originalFetch
  }
  if (params.signal.aborted) throw new Error('download cancelled')
  kokoroPipelines.set(pipelineKey('tts', params.id, host), tts)
  return (text, options) =>
    tts.generate(text, {
      voice: typeof options?.voice === 'string' ? options.voice : undefined,
      speed: typeof options?.speed === 'number' ? options.speed : undefined,
    })
}

// info 加载 TTS pipeline（按模型后端分发）
export async function loadTtsPipeline(params: {
  id: LocalTtsModelId
  cacheDir: string
  progress: VoiceProgressHandler
  signal: AbortSignal
}): Promise<TtsPipelineCallable> {
  const spec = LOCAL_TTS_MODELS[params.id]
  const host = currentModelSource().remoteHost
  const key = pipelineKey('tts', params.id, host)
  const cached = pipelines.get(key)
  if (cached) return cached as TtsPipelineCallable
  const pending = inflight.get(key)
  if (pending) return (await pending) as TtsPipelineCallable

  const task = (async () => {
    if (spec.backend === 'kokoro') {
      return loadKokoroTts(params)
    }
    return loadTransformersTts(params)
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
  const keys = [...pipelines.keys()].filter((key) => !kind || key.startsWith(`${kind}:`))
  for (const key of keys) {
    const pipe = pipelines.get(key)
    pipelines.delete(key)
    // info kokoro 适配器无 dispose；仅原生 pipeline 支持释放
    const disposable = pipe as { dispose?: () => Promise<void> | void } | undefined
    try {
      await disposable?.dispose?.()
    } catch {
      // info 释放失败不阻断删除流程
    }
  }
  for (const key of [...kokoroPipelines.keys()]) {
    if (!kind || key.startsWith(`${kind}:`)) {
      kokoroPipelines.delete(key)
    }
  }
}

// info 清理语音模型续传边车目录
export async function clearVoiceResumeParts(modelsDir: string): Promise<void> {
  await clearResumeParts(path.join(modelsDir, '.resume'))
}
