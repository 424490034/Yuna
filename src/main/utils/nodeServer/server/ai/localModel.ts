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
  type LocalModelKind,
} from '../../../aiRuntime/inference/LocalModelDownloadService'
import { onnxRuntimeBinaryService } from '../../../aiRuntime/inference/OnnxRuntimeBinaryService'
import { localFfmpegDownloadService } from '../../../aiRuntime/inference/localFfmpegDownloadService'
import { resolveFfmpegRuntime } from '../../../node/ffmpegResolver'
import { gptSovitsService, isGptSovitsTtsReady } from '../../../aiRuntime/inference/gptsovits/gptsovitsService'
import { aiLogger } from '../../../logger'
import {
  clearExternalModelByInput,
  importExternalModel,
  type ExternalModelImportResult,
} from '../../../aiRuntime/inference/localModelExternalImport'
import {
  buildLocalModelSnapshot,
  type LocalModelSnapshot,
} from './localModelSnapshot'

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

// info 校验并解析 kind，未知 kind 依旧拒绝
function parseKind(kind: string): LocalModelKind {
  if (!isLocalModelKind(kind)) throw new Error(`Unknown model kind: ${kind}`)
  return kind
}

// info 按 kind 解析服务单例；语音模型同时应用当前选择
/** 查询本地模型就绪态（桌宠语音自检等外部消费；kind+tier/modelId 定位服务） */
export async function queryLocalModelReady(body: LocalModelBody): Promise<boolean> {
  // info GPT-SoVITS 还需默认音色权重与参考音频齐全
  if (body.kind === 'tts' && body.modelId === 'gptsovits') {
    return isGptSovitsTtsReady()
  }
  const service = resolveService(body)
  const snap = buildLocalModelSnapshot(service)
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
      // info GPT-SoVITS 走独立服务
      if (body.modelId === 'gptsovits') return gptSovitsService
      if (body.modelId !== undefined) localTtsDownloadService.selectModel(body.modelId)
      return localTtsDownloadService
    case 'ffmpeg':
      return localFfmpegDownloadService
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

// info 登记外部模型目录（校验后以目录链接接入，不复制文件）
export async function importModel(requestData: LocalModelRequest): Promise<ExternalModelImportResult> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  // info ffmpeg 运行时由固定版本下载管理，不接受外部目录登记
  if (kind === 'ffmpeg') {
    return { ok: false, missing: [], error: 'ffmpeg-runtime-external-unsupported' }
  }
  const rawDir = (body as unknown as Record<string, unknown>).dir
  const dir = typeof rawDir === 'string' ? rawDir : ''
  return importExternalModel({ kind, tier: body.tier, modelId: body.modelId, dir })
}

// info 清除外部模型登记（只注销链接与标记，不删除用户目录）
export async function clearExternalModelStatus(
  requestData: LocalModelRequest,
): Promise<{ ok: boolean; removed: boolean }> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  // info ffmpeg 运行时没有外部目录登记，清理直接返回未处理
  if (kind === 'ffmpeg') {
    return { ok: false, removed: false }
  }
  const removed = await clearExternalModelByInput({
    kind,
    tier: body.tier,
    modelId: body.modelId,
    dir: '',
  })
  return { ok: true, removed }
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
  const snap = buildLocalModelSnapshot(service, body)
  // info ffmpeg 已由其它来源（环境变量/转换内核/系统 PATH）提供时按已安装展示，不再提示下载
  if (kind === 'ffmpeg' && snap.status !== 'downloading' && snap.status !== 'ready') {
    const runtime = resolveFfmpegRuntime()
    if (runtime.available) {
      return {
        ...snap,
        status: 'ready',
        progress: 100,
        source: snap.pack ? 'pack' : runtime.source,
      }
    }
  }
  // info GPT-SoVITS 引擎就绪但缺少可用音色时提示待配置
  if (body.kind === 'tts' && body.modelId === 'gptsovits' && snap.status === 'ready') {
    const ready = await isGptSovitsTtsReady()
    return { ...snap, status: ready ? 'ready' : 'needs_config' }
  }
  return snap
}

// info 下载本地模型（非阻塞，后台下载）
export async function download(requestData: LocalModelRequest): Promise<LocalModelSnapshot> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  const service = resolveService(body)
  startBackgroundDownload(service, kind)
  return buildLocalModelSnapshot(service, body)
}

// info 取消下载
export async function cancel(requestData: LocalModelRequest): Promise<LocalModelSnapshot> {
  const body = requestData.requestBody.body
  const kind = parseKind(body.kind)
  const service = resolveService(body)
  service.cancel()
  await cleanupOnnxRuntime(kind)
  return buildLocalModelSnapshot(service)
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
  return buildLocalModelSnapshot(service, body)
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
