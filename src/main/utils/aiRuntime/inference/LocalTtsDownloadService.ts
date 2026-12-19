// info 本地语音合成下载服务
// info 按模型标识选择 TTS 模型，按后端分发 transformers / GPT-SoVITS 下载加载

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

  // info 当前选择模型，默认 MMS English
  private selectedModel: LocalTtsModelId = DEFAULT_LOCAL_TTS_MODEL

  // info 切换模型，非法标识直接拒绝
  selectModel(value: unknown): LocalTtsModelId {
    if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(LOCAL_TTS_MODELS, value)) {
      // info 切换模型时清除上一模型的失败态
      if (this.selectedModel !== value) {
        this.clearError()
      }
      this.selectedModel = value as LocalTtsModelId
      return this.selectedModel
    }
    throw new Error(`Unknown TTS model: ${String(value)}`)
  }

  // info 读取当前模型标识
  currentModel(): LocalTtsModelId {
    return this.selectedModel
  }

  // info 就绪判定：dsh 云端档无本地权重恒就绪；其余原生后端需权重目录非空
  protected override isReady(): boolean {
    if (!LOCAL_TTS_MODELS[this.selectedModel].repo) {
      return true
    }
    return this.isTargetReady(this.resolveTarget())
  }

  // info TTS 下载失败保留分片与续传边车，避免每次重试从头开始；彻底清理走显式重置/删除
  protected override async cleanupAfterError(): Promise<void> {
    // info 故意不清理，等待用户重试或显式重置
  }

  // info dsh 云端档无本地权重文件：删除操作空处理，避免误触删除报错
  override async remove(): Promise<{ removed: boolean }> {
    if (!LOCAL_TTS_MODELS[this.selectedModel].repo) {
      return { removed: false }
    }
    return super.remove()
  }

  protected resolveTarget(): VoiceDownloadTarget {
    const spec = LOCAL_TTS_MODELS[this.selectedModel]
    // info dsh 云端档无本地下载面：repo 为空时抛错防误触（UI 已不给下载入口）
    if (!spec.repo) {
      throw new Error(`TTS model ${spec.id} has no downloadable weights`)
    }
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
