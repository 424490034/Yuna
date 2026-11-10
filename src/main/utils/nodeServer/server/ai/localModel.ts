// info 本地模型管理端点
// info 按 kind 分发到对应下载服务，并暴露下载源设置读写

import { localEmbeddingDownloadService } from '../../../aiRuntime/inference/LocalEmbeddingDownloadService'
import { localOcrDownloadService } from '../../../aiRuntime/inference/LocalOcrDownloadService'
import { localSttDownloadService } from '../../../aiRuntime/inference/LocalSttDownloadService'
import { localTtsDownloadService } from '../../../aiRuntime/inference/LocalTtsDownloadService'
import {
  getLocalModelsSettings,
  normalizeHfMirror,
  updateLocalModelsSettings,
} from '../../../aiRuntime/inference/localModelSettings'
import {
  isLocalModelKind,
  type LocalModelDownloadService,
  type LocalModelDownloadProgress,
  type LocalModelKind,
  type LocalModelStatus as LocalModelState,
} from '../../../aiRuntime/inference/LocalModelDownloadService'
import { onnxRuntimeBinaryService } from '../../../aiRuntime/inference/OnnxRuntimeBinaryService'
import { aiLogger } from '../../../logger'

// info 请求体
interface LocalModelBody {
  kind: string
  tier?: unknown
  modelId?: unknown
}

// info 端点请求结构
interface LocalModelRequest {
  requestBody: { body: LocalModelBody }
}

// info 设置保存请求结构
interface LocalModelSettingsRequest {
  requestBody: { body: { hfMirror?: unknown } }
}

// info 状态响应（含最近一次进度详情）
interface LocalModelSnapshot {
  status: LocalModelState
  progress: number
  loaded?: number
  total?: number
  bytesPerSecond?: number
  etaSeconds?: number
  mirror?: string
  attempt?: number
  /** 最近一次下载失败原因 */
  error?: string
}

// info 校验并解析 kind，未知 kind 依旧拒绝
function parseKind(kind: string): LocalModelKind {
  if (!isLocalModelKind(kind)) throw new Error(`Unknown model kind: ${kind}`)
  return kind
}

// info 按 kind 解析服务单例；语音模型同时应用当前选择
/** 查询本地模型就绪态（桌宠语音自检等外部消费；kind+tier/modelId 定位服务） */
export function queryLocalModelReady(body: LocalModelBody): boolean {
  const service = resolveService(body)
  const snap = snapshot(service)
  return snap.status === 'ready'
}

function resolveService(body: LocalModelBody): LocalModelDownloadService {
  const kind = parseKind(body.kind)
  switch (kind) {
    case 'embedding':
      return localEmbeddingDownloadService
    case 'ocr':
      return localOcrDownloadService
    case 'stt':
      if (body.tier !== undefined) localSttDownloadService.selectTier(body.tier)
      return localSttDownloadService
    case 'tts':
      if (body.modelId !== undefined) localTtsDownloadService.selectModel(body.modelId)
      return localTtsDownloadService
  }
}

// info 生成当前服务快照（进度详情取最近一次负载）
function snapshot(service: LocalModelDownloadService): LocalModelSnapshot {
  const info: LocalModelDownloadProgress | null = service.getProgressInfo()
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
  }
}

// info 仅 embedding / ocr 依赖共享 onnxruntime
function needsOnnxRuntime(kind: LocalModelKind): boolean {
  return kind === 'embedding' || kind === 'ocr'
}

// info 清理共享 onnxruntime（仅当其他 onnx 模型不再使用时）
async function cleanupOnnxRuntime(kind: LocalModelKind): Promise<void> {
  if (!needsOnnxRuntime(kind)) return
  const otherStatus =
    kind === 'embedding' ? localOcrDownloadService.getStatus() : localEmbeddingDownloadService.getStatus()
  await onnxRuntimeBinaryService
    .removeIfUnused(otherStatus === 'ready' || otherStatus === 'downloading')
    .catch(() => {})
}

// info 后台下载并记录失败
function startBackgroundDownload(service: LocalModelDownloadService, kind: LocalModelKind): void {
  service.download().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('cancelled')) {
      aiLogger.info(`[localModel] ${kind} download cancelled by user`)
    } else {
      aiLogger.error(`[localModel] background ${kind} download error:`, error)
    }
    cleanupOnnxRuntime(kind).catch(() => {})
  })
}

// info 获取本地模型状态（含进度）
export async function status(requestData: LocalModelRequest): Promise<LocalModelSnapshot> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  const service = resolveService(body)
  // info 权重仍在但运行时（如 onnxruntime）缺失：自动后台补齐，避免升级/重装后被误判为未下载
  if (service.getStatus() === 'not_downloaded' && service.hasWeights() && !service.runtimeReady()) {
    startBackgroundDownload(service, kind)
  }
  return snapshot(service)
}

// info 下载本地模型（非阻塞，后台下载）
export async function download(requestData: LocalModelRequest): Promise<LocalModelSnapshot> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  const service = resolveService(body)
  startBackgroundDownload(service, kind)
  return snapshot(service)
}

// info 取消下载
export async function cancel(requestData: LocalModelRequest): Promise<LocalModelSnapshot> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  const service = resolveService(body)
  service.cancel()
  await cleanupOnnxRuntime(kind)
  return snapshot(service)
}

// info 删除本地模型
export async function remove(requestData: LocalModelRequest): Promise<{ removed: boolean }> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  const service = resolveService(body)
  const result = await service.remove()
  await cleanupOnnxRuntime(kind)
  return result
}

// info 手动重置本地模型（中断下载并清理残留，供异常时用户主动恢复）
export async function reset(requestData: LocalModelRequest): Promise<LocalModelSnapshot> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  const service = resolveService(body)
  await service.reset()
  await cleanupOnnxRuntime(kind)
  return snapshot(service)
}

// info 读取本地模型设置
export async function settingsGet(): Promise<ReturnType<typeof getLocalModelsSettings>> {
  return getLocalModelsSettings()
}

// info 保存本地模型设置（按域合并）
export async function settingsSave(
  requestData: LocalModelSettingsRequest,
): Promise<ReturnType<typeof getLocalModelsSettings>> {
  const body = requestData.requestBody.body ?? {}
  return updateLocalModelsSettings({ hfMirror: normalizeHfMirror(body.hfMirror) })
}
