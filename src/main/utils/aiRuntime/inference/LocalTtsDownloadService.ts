// info 本地语音合成下载服务
// info 按模型标识选择 TTS 模型，speecht5 同时拉取声码器伴随仓库

import {
  DEFAULT_LOCAL_TTS_MODEL,
  LOCAL_TTS_MODELS,
  type LocalTtsModelId,
} from '../../../../shared/ide/localVoiceModels'
import { TTS_MODELS_DIR } from './localModelPaths'
import { LocalVoiceDownloadService, type VoiceDownloadTarget } from './LocalVoiceDownloadService'
import { loadTtsPipeline, type VoiceProgressHandler } from './localVoicePipeline'

/**
 * 本地 TTS 下载服务
 * 状态机、IPC 广播与删除流程复用语音模型基类
 */
class LocalTtsDownloadService extends LocalVoiceDownloadService {
  protected readonly kind = 'tts' as const

  protected readonly modelsDir = TTS_MODELS_DIR

  // info 当前选择模型，默认 kokoro
  private selectedModel: LocalTtsModelId = DEFAULT_LOCAL_TTS_MODEL

  // info 切换模型，非法标识直接拒绝
  selectModel(value: unknown): LocalTtsModelId {
    if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(LOCAL_TTS_MODELS, value)) {
      this.selectedModel = value as LocalTtsModelId
      return this.selectedModel
    }
    throw new Error(`Unknown TTS model: ${String(value)}`)
  }

  // info 读取当前模型标识
  currentModel(): LocalTtsModelId {
    return this.selectedModel
  }

  protected resolveTarget(): VoiceDownloadTarget {
    const spec = LOCAL_TTS_MODELS[this.selectedModel]
    return {
      modelId: spec.id,
      repo: spec.repo,
      companionRepo: spec.companionRepo,
    }
  }

  protected async loadPipeline(
    target: VoiceDownloadTarget,
    cacheDir: string,
    progress: VoiceProgressHandler,
    signal: AbortSignal,
  ): Promise<void> {
    await loadTtsPipeline({
      id: target.modelId as LocalTtsModelId,
      cacheDir,
      progress,
      signal,
    })
  }
}

// info 单例
export const localTtsDownloadService = new LocalTtsDownloadService()
