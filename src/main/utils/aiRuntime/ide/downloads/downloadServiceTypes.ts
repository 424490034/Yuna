// info 下载服务公共类型、默认值与错误定义

import type {
  DownloadErrorCode,
  DownloadProgress,
  DownloadResult,
  DownloadTask,
} from './downloadTypes'

/** 默认最大活跃任务数 */
export const DEFAULT_DOWNLOAD_SERVICE_MAX_ACTIVE_TASKS = 64

/** 默认历史记录上限 */
export const DEFAULT_DOWNLOAD_SERVICE_HISTORY_LIMIT = 50

/** 下载任务状态 */
export type DownloadServiceStatus = 'queued' | 'downloading' | 'completed' | 'failed' | 'cancelled'

/** 下载服务接收的任务描述 */
export type DownloadServiceTask = DownloadTask

/** 下载服务返回的结果 */
export type DownloadServiceResult = DownloadResult

/** 下载失败快照 */
export interface DownloadServiceFailure {
  /** 任务 id */
  id: string
  /** 错误码 */
  code: DownloadErrorCode
  /** 错误说明 */
  message: string
}

/** 包含任务状态与字节数的进度事件 */
export interface DownloadServiceProgress extends DownloadProgress {
  /** 当前任务状态 */
  status: DownloadServiceStatus
}

/** 对外暴露的任务状态快照 */
export interface DownloadStatusRecord {
  /** 任务 id */
  id: string
  /** 来源 URL */
  url: string
  /** 已校验的目标绝对路径 */
  destPath: string
  /** 当前状态 */
  status: DownloadServiceStatus
  /** 已接收字节数 */
  receivedBytes: number
  /** 总字节数（未知为 null） */
  totalBytes: number | null
  /** 是否处于断点续传 */
  resumed: boolean
  /** 创建时间戳 */
  createdAt: number
  /** 开始下载时间戳 */
  startedAt: number | null
  /** 结束时间戳 */
  finishedAt: number | null
  /** 成功结果（仅完成状态存在） */
  result?: DownloadServiceResult
  /** 失败信息（失败或取消状态存在） */
  failure?: DownloadServiceFailure
}

/** 下载服务选项 */
export interface DownloadServiceOptions {
  /** 目标文件允许写入的根目录 */
  rootDir: string
  /** 并发下载数（缺省 3） */
  concurrency?: number
  /** 最大活跃任务数（缺省 64） */
  maxActiveTasks?: number
  /** 单任务字节上限（缺省 1 GiB；任务值只会被收紧） */
  maxBytes?: number
  /** 历史记录上限（缺省 50；0 表示不保留） */
  historyLimit?: number
  /** 全局进度回调 */
  onProgress?: DownloadProgressListener
}

/** 进度监听函数 */
export type DownloadProgressListener = (progress: DownloadServiceProgress) => void

/** 下载服务错误码 */
export type DownloadServiceErrorCode =
  | 'invalid-options'
  | 'invalid-task'
  | 'path-escape'
  | 'duplicate-id'
  | 'max-active'
  | 'unknown-id'
  | 'closed'

/** 下载服务错误（携带错误码与可选任务 id） */
export class DownloadServiceError extends Error {
  /** 错误码 */
  readonly code: DownloadServiceErrorCode
  /** 关联任务 id */
  readonly id?: string

  constructor(code: DownloadServiceErrorCode, message: string, id?: string) {
    super(message)
    this.name = 'DownloadServiceError'
    this.code = code
    this.id = id
  }
}
