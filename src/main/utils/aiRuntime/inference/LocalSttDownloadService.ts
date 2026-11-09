// info 本地语音识别（Whisper）下载服务
// info 按档位选择模型，首次初始化 pipeline 即下载权重

import {
  DEFAULT_LOCAL_STT_TIER,
  LOCAL_STT_MODELS,
  type LocalSttTier,
} from '../../../../shared/ide/localVoiceModels'
import { STT_MODELS_DIR } from './localModelPaths'
import { LocalVoiceDownloadService, type VoiceDownloadTarget } from './LocalVoiceDownloadService'
import { loadSttPipeline, peekSttPipeline, type VoiceProgressHandler } from './localVoicePipeline'

/**
 * 本地 Whisper 语音识别下载服务
 * 状态机、IPC 广播与删除流程复用语音模型基类
 */
class LocalSttDownloadService extends LocalVoiceDownloadService {
  protected readonly kind = 'stt' as const

  protected readonly modelsDir = STT_MODELS_DIR

  // info 当前选择档位，默认 base
  private selectedTier: LocalSttTier = DEFAULT_LOCAL_STT_TIER

  // info 切换档位，非法档位直接拒绝
  selectTier(value: unknown): LocalSttTier {
    if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(LOCAL_STT_MODELS, value)) {
      // info 切换档位时清除上一档位的失败态
      if (this.selectedTier !== value) {
        this.clearError()
      }
      this.selectedTier = value as LocalSttTier
      return this.selectedTier
    }
    throw new Error(`Unknown STT tier: ${String(value)}`)
  }

  // info 读取当前档位
  currentTier(): LocalSttTier {
    return this.selectedTier
  }

  // info 指定档位是否已下载就绪（不受当前选择档位影响）
  isTierReady(tier: LocalSttTier): boolean {
    if (!Object.prototype.hasOwnProperty.call(LOCAL_STT_MODELS, tier)) {
      return false
    }
    return this.isTargetReady({ modelId: tier, repo: LOCAL_STT_MODELS[tier].repo })
  }

  protected resolveTarget(): VoiceDownloadTarget {
    const spec = LOCAL_STT_MODELS[this.selectedTier]
    return { modelId: spec.tier, repo: spec.repo }
  }

  protected async loadPipeline(
    target: VoiceDownloadTarget,
    cacheDir: string,
    progress: VoiceProgressHandler,
    signal: AbortSignal,
  ): Promise<void> {
    await loadSttPipeline({
      tier: target.modelId as LocalSttTier,
      cacheDir,
      progress,
      signal,
    })
  }
}

// info 单例
export const localSttDownloadService = new LocalSttDownloadService()

// info 指定档位模型是否就绪（按该档位 ready 标记与权重判定）
export function isSttModelReady(tier: LocalSttTier): boolean {
  return localSttDownloadService.isTierReady(tier)
}

// info 读取已缓存的 STT pipeline（未加载返回 null）
export function getCachedSttPipeline(tier: LocalSttTier): ReturnType<typeof peekSttPipeline> | null {
  return peekSttPipeline(tier) ?? null
}
