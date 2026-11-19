// info 下载模块公共类型与错误定义

/** 默认单文件下载上限（1 GiB） */
export const DEFAULT_MAX_DOWNLOAD_BYTES = 1024 * 1024 * 1024

/** 默认下载超时（5 分钟） */
export const DEFAULT_DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000

/** 默认并发下载数 */
export const DEFAULT_DOWNLOAD_CONCURRENCY = 3

/** 下载错误码 */
export type DownloadErrorCode =
  | 'cancelled'
  | 'timeout'
  | 'size-limit'
  | 'checksum-mismatch'
  | 'http-error'
  | 'network-error'

/** 下载错误（携带任务 id 与错误码） */
export class DownloadError extends Error {
  /** 错误码 */
  readonly code: DownloadErrorCode
  /** 任务 id */
  readonly id: string

  constructor(code: DownloadErrorCode, id: string, message: string) {
    super(message)
    this.name = 'DownloadError'
    this.code = code
    this.id = id
  }
}

/** 下载进度事件 */
export interface DownloadProgress {
  /** 任务 id */
  id: string
  /** 来源 URL */
  url: string
  /** 目标文件路径 */
  destPath: string
  /** 已接收字节数 */
  receivedBytes: number
  /** 总字节数（未知为 null） */
  totalBytes: number | null
  /** 是否处于断点续传 */
  resumed: boolean
}

/** 单个下载任务 */
export interface DownloadTask {
  /** 任务 id（队列内唯一） */
  id: string
  /** 来源 URL */
  url: string
  /** 目标文件绝对路径 */
  destPath: string
  /** 额外请求头 */
  headers?: Record<string, string>
  /** 期望的 SHA-256（缺省不校验） */
  expectedSha256?: string
  /** 单文件上限（缺省 1 GiB） */
  maxBytes?: number
  /** 超时毫秒数（缺省 5 分钟） */
  timeoutMs?: number
  /** 是否允许断点续传（缺省允许） */
  resume?: boolean
}

/** 下载结果 */
export interface DownloadResult {
  /** 任务 id */
  id: string
  /** 来源 URL */
  url: string
  /** 最终文件路径 */
  destPath: string
  /** 实际写入字节数 */
  bytes: number
  /** 是否使用了断点续传 */
  resumed: boolean
  /** 实际文件 SHA-256 */
  sha256: string
}

/** 队列选项 */
export interface DownloadQueueOptions {
  /** 并发数（缺省 3） */
  concurrency?: number
  /** 进度回调 */
  onProgress?: (progress: DownloadProgress) => void
}

/** 队列对外能力 */
export interface DownloadQueue {
  /** 任务数量（排队加进行中） */
  readonly size: number
  /** 加入下载任务 */
  enqueue(task: DownloadTask): Promise<DownloadResult>
  /** 取消任务（进行中或排队中） */
  cancel(id: string): boolean
}

/** 单文件下载选项 */
export interface DownloadFileOptions {
  /** 外部取消信号 */
  signal?: AbortSignal
  /** 进度回调 */
  onProgress?: (progress: DownloadProgress) => void
}
