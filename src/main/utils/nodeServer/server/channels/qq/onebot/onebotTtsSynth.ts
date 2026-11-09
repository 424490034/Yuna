// src/main/utils/nodeServer/server/channels/qq/onebot/onebotTtsSynth.ts
// info OneBot 语音回复：把本地 TTS 合成结果写成 wav 文件，不做播放与清理

import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import { LOCAL_TTS_MODELS, type LocalTtsModelId } from '../../../../../../../shared/ide/localVoiceModels'
import { TTS_MODELS_DIR } from '../../../../../aiRuntime/inference/localModelPaths'
import { loadTtsPipeline } from '../../../../../aiRuntime/inference/localVoicePipeline'
import {
  encodeWav,
  extractRawAudio,
  isLocalTtsModelReady,
  type LocalTtsPipelineCallable,
} from '../../../../../aiRuntime/ide/voice/ttsEngines/localTtsEngine'
import { toErrorMessage } from '../../../../../aiRuntime/ide/voice/ttsEngines/types'

// info 合成参数
export interface SynthesizeToWavParams {
  // info 待合成文本
  text: string
  // info 本地合成模型
  model: LocalTtsModelId
  // info 音色（仅 kokoro 生效）
  voice?: string
  // info wav 输出目录（不存在时自动创建）
  outDir: string
  // info 可注入依赖，便于单测替换就绪判定与 pipeline
  deps?: {
    isReady?: (model: LocalTtsModelId) => Promise<boolean>
    loadPipeline?: (model: LocalTtsModelId) => Promise<LocalTtsPipelineCallable>
  }
}

// info 合成结果
export type SynthesizeToWavResult =
  | { ok: true; filePath: string }
  | { ok: false; reason: string }

// info 未就绪原因文案
const NOT_READY_REASON = '本地语音模型未下载'

// info 默认 pipeline 加载：走推理层缓存，忽略下载进度
async function loadLocalPipeline(model: LocalTtsModelId): Promise<LocalTtsPipelineCallable> {
  const pipe = await loadTtsPipeline({
    id: model,
    cacheDir: TTS_MODELS_DIR,
    progress: () => undefined,
    signal: new AbortController().signal,
  })
  return pipe as unknown as LocalTtsPipelineCallable
}

// info 组装 pipeline 调用选项：仅声明支持音色的模型传入 voice
function buildOptions(model: LocalTtsModelId, voice?: string): Record<string, unknown> {
  const options: Record<string, unknown> = {}
  if (LOCAL_TTS_MODELS[model].supportsVoice && voice) {
    options.voice = voice
  }
  return options
}

// info 合成到 wav 文件：未就绪或失败均以结果对象降级，不抛错
export async function synthesizeToWavFile(
  params: SynthesizeToWavParams,
): Promise<SynthesizeToWavResult> {
  const text = params.text.trim()
  if (!text) {
    return { ok: false, reason: '合成文本为空' }
  }
  const isReady = params.deps?.isReady ?? isLocalTtsModelReady
  const loadPipeline = params.deps?.loadPipeline ?? loadLocalPipeline
  try {
    if (!(await isReady(params.model))) {
      return { ok: false, reason: NOT_READY_REASON }
    }
    const pipeline = await loadPipeline(params.model)
    const result = await pipeline(text, buildOptions(params.model, params.voice))
    const { samples, sampleRate } = extractRawAudio(result)
    await fs.promises.mkdir(params.outDir, { recursive: true })
    const filePath = path.join(params.outDir, `onebot-tts-${randomUUID()}.wav`)
    await fs.promises.writeFile(filePath, encodeWav(samples, sampleRate))
    return { ok: true, filePath }
  } catch (error) {
    return { ok: false, reason: `本地语音合成失败：${toErrorMessage(error)}` }
  }
}
