import { BrowserWindow } from 'electron'
import { IpcMainKey } from '../../../consts'
import { aiLogger } from '../../logger'

// 下载进度 / 终端状态负载
export interface LocalModelDownloadProgress {
  status: string
  percent: number
  loaded?: number
  total?: number
  file?: string
  /** 实时速率（字节/秒） */
  bytesPerSecond?: number
  /** 预计剩余秒数 */
  etaSeconds?: number
  /** 当前镜像 URL */
  mirror?: string
  /** 当前镜像内的重试次数 */
  attempt?: number
}

// 广播到所有 BrowserWindow 的 IPC 事件负载
export interface LocalModelDownloadIpcPayload {
  model: LocalModelKind
  status: string
  percent: number
  loaded?: number
  total?: number
  file?: string
  /** 实时速率（字节/秒） */
  bytesPerSecond?: number
  /** 预计剩余秒数 */
  etaSeconds?: number
  /** 当前镜像 URL */
  mirror?: string
  /** 当前镜像内的重试次数 */
  attempt?: number
}

// 本地模型下载/可用性状态
export type LocalModelStatus = 'not_downloaded' | 'downloading' | 'ready' | 'error' | 'unsupported'

// 本地模型种类
export type LocalModelKind = 'embedding' | 'ocr' | 'stt' | 'tts' | 'ffmpeg'

// 全部本地模型种类，用于运行时校验
export const LOCAL_MODEL_KINDS: readonly LocalModelKind[] = ['embedding', 'ocr', 'stt', 'tts', 'ffmpeg']

// 判断字符串是否为合法模型种类
export function isLocalModelKind(value: unknown): value is LocalModelKind {
  return typeof value === 'string' && (LOCAL_MODEL_KINDS as readonly string[]).includes(value)
}

/**
 * 本地模型下载抽象基类
 * 提供下载/取消状态机、状态查询、进度回调、取消机制。
 * 子类负责模型特定的就绪检测、实际下载工作、移除和失败后清理。
 * 跨重启无状态 — 数据源是磁盘文件而非内存。
 */
export abstract class LocalModelDownloadService {
  protected downloading = false
  protected abortController: AbortController | null = null
  // 当前活跃下载；并发调用者等待同一 Promise
  private inFlight: Promise<void> | null = null

  // 当前下载进度百分比（0-100），用于前端轮询
  private currentProgress = 0

  // 最近一次进度负载（含速度/剩余时间等），供状态快照返回
  private lastProgressPayload: LocalModelDownloadProgress | null = null

  // 最近一次下载失败原因（非空时状态查询返回 error，便于用户重试/重置）
  private lastError: string | null = null

  // 标记进度广播和错误日志；选择对应的渲染端下载卡片
  protected abstract readonly kind: LocalModelKind

  // 模型文件是否完整存在于磁盘
  protected abstract isReady(): boolean

  // 下载模型；成功后必须广播 terminal `ready`
  protected abstract performDownload(signal: AbortSignal): Promise<void>

  // 从磁盘删除模型
  abstract remove(): Promise<{ removed: boolean }>

  // 平台是否支持该模型（默认排除 Intel Mac 的 onnxruntime 依赖模型）
  protected isPlatformSupported(): boolean {
    return !(process.platform === 'darwin' && process.arch === 'x64')
  }

  // 下载失败后的尽力清理（如删除部分文件）
  protected cleanupAfterError(): Promise<void> {
    return Promise.resolve()
  }

  // 清除失败态（切换模型/档位时调用，避免错误态串到其他模型）
  protected clearError(): void {
    this.lastError = null
  }

  // 安全的失败清理包装
  private async safeCleanupAfterError(): Promise<void> {
    try {
      await this.cleanupAfterError()
    } catch (cleanupError) {
      aiLogger.warn(`local ${this.kind} model cleanup after error failed`, cleanupError)
    }
  }

  getStatus(): LocalModelStatus {
    // 平台不支持时直接给出 unsupported，避免前端展示可下载状态
    if (!this.isPlatformSupported()) return 'unsupported'
    if (this.downloading) return 'downloading'
    const ready = this.isReady()
    // 诊断日志：每次状态查询
    aiLogger.info(`[LocalModelDownloadService:DIAG] ${this.kind} getStatus: downloading=${this.downloading}, isReady=${ready}, error=${this.lastError ?? ''}`)
    // info 失败后保留 error 态，避免轮询把错误覆盖成「未下载」导致用户无法感知
    if (!ready && this.lastError) return 'error'
    return ready ? 'ready' : 'not_downloaded'
  }

  /**
   * 模型权重是否已在磁盘（不含运行时依赖）。
   * 用于升级/重装后权重仍在、仅运行时缺失时自动修复，避免要求用户整包重下。
   */
  hasWeights(): boolean {
    return this.isReady()
  }

  /** 运行时依赖（如 onnxruntime 二进制）是否就绪；无外部依赖时恒为 true */
  runtimeReady(): boolean {
    return true
  }

  /** 最近一次下载失败原因（无失败返回 null） */
  getLastError(): string | null {
    return this.lastError
  }

  /** 获取当前下载进度百分比（0-100） */
  getProgress(): number {
    return this.currentProgress
  }

  /** 获取最近一次进度负载（含速度/剩余时间/镜像/重试次数） */
  getProgressInfo(): LocalModelDownloadProgress | null {
    return this.lastProgressPayload
  }

  async download(): Promise<void> {
    if (!this.isPlatformSupported()) {
      throw new Error(`Local ${this.kind} model download is not supported on ${process.platform} ${process.arch}.`)
    }
    // 合并并发调用者
    if (this.inFlight) return this.inFlight
    this.downloading = true
    this.currentProgress = 0
    this.lastProgressPayload = null
    // info 新一次下载清除上次错误态
    this.lastError = null
    this.abortController = new AbortController()
    const { signal } = this.abortController
    this.inFlight = (async () => {
      try {
        await this.performDownload(signal)
        // info 成功即清除历史错误态
        this.lastError = null
        // 诊断日志：下载完成后检查文件状态
        aiLogger.info(`[LocalModelDownloadService:DIAG] ${this.kind} performDownload succeeded, isReady=${this.isReady()}`)
        // 下载成功后广播 ready 状态（此时 downloading 仍为 true，但 IPC 事件携带权威状态）
        this.onProgress({ status: 'ready', percent: 100 })
      } catch (error) {
        if (signal.aborted) {
          await this.safeCleanupAfterError()
          throw error
        }
        aiLogger.error(`local ${this.kind} model download failed`, error)
        // info 记录失败原因，供状态查询返回 error（不再静默回退未下载）
        this.lastError = error instanceof Error ? error.message : String(error)
        await this.safeCleanupAfterError()
        this.onProgress({ status: 'error', percent: 0 })
        throw error
      } finally {
        this.downloading = false
        this.abortController = null
        this.inFlight = null
      }
    })()
    return this.inFlight
  }

  cancel(): void {
    this.abortController?.abort(new Error('download cancelled'))
  }

  /**
   * 手动重置：中断在途下载并清理残留（不完整/损坏文件），恢复到未下载状态
   * 供下载失败、卡死或状态异常时由用户主动触发
   * @returns 是否清理到磁盘文件
   */
  async reset(): Promise<{ removed: boolean }> {
    // info 先中止在途下载，避免清理时文件仍被写入
    this.cancel()
    const inflight = this.inFlight
    if (inflight) {
      try {
        await inflight
      } catch {
        // info 取消导致的失败属预期，忽略
      }
    }
    const result = await this.remove().catch(() => ({ removed: false }))
    // info 复位内部状态与进度，广播未下载态供前端刷新
    this.downloading = false
    this.currentProgress = 0
    this.lastProgressPayload = null
    // info 重置即清除错误态
    this.lastError = null
    this.abortController = null
    this.inFlight = null
    this.onProgress({ status: 'not_downloaded', percent: 0 })
    return result
  }

  // 进度回调，存储当前进度并广播到所有窗口
  protected onProgress(payload: LocalModelDownloadProgress): void {
    this.currentProgress = payload.percent
    this.lastProgressPayload = payload
    // 通过 IPC 广播实时进度到所有窗口
    const ipcPayload: LocalModelDownloadIpcPayload = {
      model: this.kind,
      status: payload.status,
      percent: payload.percent,
      loaded: payload.loaded,
      total: payload.total,
      file: payload.file,
      bytesPerSecond: payload.bytesPerSecond,
      etaSeconds: payload.etaSeconds,
      mirror: payload.mirror,
      attempt: payload.attempt,
    }
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send(IpcMainKey.LocalModelDownloadProgress, ipcPayload)
    }
  }
}