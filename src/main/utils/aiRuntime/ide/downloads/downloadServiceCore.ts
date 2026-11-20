// info 宿主下载服务：包装有界队列，提供启动、取消、状态、列表、历史、进度订阅与清理

import path from 'node:path'

import {
  createDownloadQueue,
  DEFAULT_DOWNLOAD_CONCURRENCY,
  DEFAULT_MAX_DOWNLOAD_BYTES,
  type DownloadQueue,
  type DownloadTask,
} from './downloadQueueCore'
import { DownloadTaskStore } from './downloadServiceStore'
import {
  normalizePositive,
  resolveScopedPath,
  toSnapshot,
  validateUrl,
} from './downloadServiceSupport'
import {
  DEFAULT_DOWNLOAD_SERVICE_HISTORY_LIMIT,
  DEFAULT_DOWNLOAD_SERVICE_MAX_ACTIVE_TASKS,
  DownloadServiceError,
  type DownloadProgressListener,
  type DownloadServiceOptions,
  type DownloadServiceTask,
  type DownloadStatusRecord,
} from './downloadServiceTypes'

export {
  DEFAULT_DOWNLOAD_SERVICE_HISTORY_LIMIT,
  DEFAULT_DOWNLOAD_SERVICE_MAX_ACTIVE_TASKS,
  DownloadServiceError,
} from './downloadServiceTypes'
export type {
  DownloadProgressListener,
  DownloadServiceErrorCode,
  DownloadServiceFailure,
  DownloadServiceOptions,
  DownloadServiceProgress,
  DownloadServiceResult,
  DownloadServiceStatus,
  DownloadServiceTask,
  DownloadStatusRecord,
} from './downloadServiceTypes'

/** 宿主下载服务实现 */
export class DownloadService {
  /** 目标文件根目录 */
  private readonly rootDir: string
  /** 单任务字节上限 */
  private readonly maxBytes: number
  /** 最大活跃任务数 */
  private readonly maxActiveTasks: number
  /** 有界下载队列 */
  private readonly queue: DownloadQueue
  /** 任务状态存储 */
  private readonly store: DownloadTaskStore
  /** 是否已关闭 */
  private closed = false

  constructor(options: DownloadServiceOptions) {
    if (!options || typeof options.rootDir !== 'string' || options.rootDir.trim() === '') {
      throw new DownloadServiceError('invalid-options', '下载服务必须提供 rootDir')
    }
    this.rootDir = path.resolve(options.rootDir)
    this.maxBytes = normalizePositive(options.maxBytes, DEFAULT_MAX_DOWNLOAD_BYTES)
    this.maxActiveTasks = normalizePositive(
      options.maxActiveTasks,
      DEFAULT_DOWNLOAD_SERVICE_MAX_ACTIVE_TASKS,
    )
    /** 并发数 */
    const concurrency = normalizePositive(options.concurrency, DEFAULT_DOWNLOAD_CONCURRENCY)
    this.store = new DownloadTaskStore({
      historyLimit: normalizePositive(
        options.historyLimit,
        DEFAULT_DOWNLOAD_SERVICE_HISTORY_LIMIT,
        true,
      ),
      onProgress: options.onProgress,
    })
    this.queue = createDownloadQueue({
      concurrency,
      onProgress: (progress) => this.store.handleProgress(progress),
    })
  }

  /** 启动下载任务并返回初始状态快照 */
  start(task: DownloadServiceTask): DownloadStatusRecord {
    if (this.closed) {
      throw new DownloadServiceError('closed', '下载服务已关闭', task?.id)
    }
    if (!task || typeof task !== 'object' || typeof task.id !== 'string' || task.id.trim() === '') {
      throw new DownloadServiceError('invalid-task', '任务 id 不能为空')
    }
    /** 归一化任务 id */
    const id = task.id.trim()
    /** 校验后的 URL */
    const url = validateUrl(task.url, id)
    /** 校验后的目标路径 */
    const destPath = resolveScopedPath(this.rootDir, task.destPath, id)
    if (this.store.has(id)) {
      throw new DownloadServiceError('duplicate-id', `任务 id 已存在：${id}`, id)
    }
    if (this.store.activeCount >= this.maxActiveTasks) {
      throw new DownloadServiceError('max-active', `活跃任务已达上限：${this.maxActiveTasks}`, id)
    }
    /** 请求的字节上限 */
    const requestedMax = task.maxBytes ?? this.maxBytes
    if (!Number.isFinite(requestedMax) || requestedMax <= 0) {
      throw new DownloadServiceError('invalid-task', '任务字节上限必须为正数', id)
    }
    /** 初始任务记录 */
    const record: DownloadStatusRecord = {
      id,
      url,
      destPath,
      status: 'queued',
      receivedBytes: 0,
      totalBytes: null,
      resumed: false,
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
    }
    /** 交给队列的任务（服务上限只会收紧任务上限） */
    const queuedTask: DownloadTask = {
      ...task,
      id,
      url,
      destPath,
      maxBytes: Math.min(requestedMax, this.maxBytes),
    }
    /** 队列结算 Promise */
    const completion = this.queue.enqueue(queuedTask).then(
      (result) => this.store.settle(record, { result }),
      (error) => this.store.settle(record, { error }),
    )
    this.store.add(record, completion)
    return toSnapshot(record)
  }

  /** 取消排队中或进行中的任务 */
  cancel(id: string): boolean {
    if (!this.store.hasActive(id)) {
      return false
    }
    return this.queue.cancel(id)
  }

  /** 查询指定任务的状态（活跃优先，其次历史） */
  status(id: string): DownloadStatusRecord | null {
    return this.store.status(id)
  }

  /** 列出全部活跃任务 */
  list(): DownloadStatusRecord[] {
    return this.store.list()
  }

  /** 列出历史任务（最新在前，受上限约束） */
  history(): DownloadStatusRecord[] {
    return this.store.history()
  }

  /** 订阅进度事件并返回取消订阅函数 */
  subscribe(listener: DownloadProgressListener): () => void {
    return this.store.subscribe(listener)
  }

  /** 等待指定任务结算 */
  whenSettled(id: string): Promise<DownloadStatusRecord> {
    return this.store.whenSettled(id)
  }

  /** 取消全部任务、等待结算并清空历史与订阅 */
  async cleanup(): Promise<void> {
    this.closed = true
    /** 清理前的待结算 Promise */
    const pending = this.store.pending()
    for (const id of this.store.activeIds()) {
      this.queue.cancel(id)
    }
    await Promise.all(pending)
    this.store.clear()
  }
}

/** 创建宿主下载服务 */
export function createDownloadService(options: DownloadServiceOptions): DownloadService {
  return new DownloadService(options)
}
