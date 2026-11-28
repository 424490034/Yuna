// info 本地模型状态快照构建
// info 统一输出进度、错误、外部登记与 ffmpeg 真实来源，供各端点复用

import {
  isLocalModelKind,
  type LocalModelDownloadProgress,
  type LocalModelDownloadService,
  type LocalModelStatus as LocalModelState,
} from '../../../aiRuntime/inference/LocalModelDownloadService'
import {
  hasExternalModel,
  resolveExternalModelKey,
} from '../../../aiRuntime/inference/localModelExternalImport'
import { resolveFfmpegRuntime } from '../../../node/ffmpegResolver'
import { isLocalModelPackManaged } from '../../../aiRuntime/inference/localModelPack'

/** 快照请求体（只取定位模型所需的字段） */
export interface LocalModelSnapshotBody {
  /** 模型种类 */
  kind: string
  /** STT 档位 */
  tier?: unknown
  /** TTS 模型标识 */
  modelId?: unknown
}

/** 本地模型状态响应 */
export interface LocalModelSnapshot {
  /** 状态 */
  status: LocalModelState | 'needs_config'
  /** 进度百分比 */
  progress: number
  /** 已下载字节 */
  loaded?: number
  /** 总字节 */
  total?: number
  /** 实时速率 */
  bytesPerSecond?: number
  /** 预计剩余秒数 */
  etaSeconds?: number
  /** 当前镜像地址 */
  mirror?: string
  /** 当前镜像重试次数 */
  attempt?: number
  /** 是否登记了外部目录 */
  external?: boolean
  /** 是否由整合包接管 */
  pack?: boolean
  /** 真实来源（仅 ffmpeg 运行时返回） */
  source?: string
  /** 最后一次下载失败原因 */
  error?: string
}

/**
 * 生成当前服务快照
 * @param service 下载服务
 * @param body 请求体（用于定位模型与外部登记键）
 * @returns 状态快照
 */
export function buildLocalModelSnapshot(
  service: LocalModelDownloadService,
  body?: LocalModelSnapshotBody,
): LocalModelSnapshot {
  const info: LocalModelDownloadProgress | null = service.getProgressInfo()
  const kind = body && isLocalModelKind(body.kind) ? body.kind : null
  // info ffmpeg 不支持外部目录登记，只有权重模型才解析外部目录键
  const modelKey =
    kind && kind !== 'ffmpeg'
      ? resolveExternalModelKey({ kind, tier: body?.tier, modelId: body?.modelId, dir: '' })
      : null
  return {
    status: service.getStatus(),
    progress: service.getProgress(),
    loaded: info?.loaded,
    total: info?.total,
    bytesPerSecond: info?.bytesPerSecond,
    etaSeconds: info?.etaSeconds,
    mirror: info?.mirror,
    attempt: info?.attempt,
    error: service.getLastError() ?? undefined,
    // info ffmpeg 透出真实来源，面板据此展示"已安装（来源）"
    ...(kind === 'ffmpeg' ? { source: resolveFfmpegRuntime().source } : {}),
    ...(kind && modelKey ? { external: hasExternalModel(kind, modelKey) } : {}),
    ...(kind
      ? {
          pack: isLocalModelPackManaged(kind, {
            tier: body?.tier,
            modelId: body?.modelId,
          }),
        }
      : {}),
  }
}
