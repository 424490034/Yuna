// info 有界并发下载队列：真实 HTTP、进度回调、取消、超时、大小上限、断点续传与校验

import { downloadFile } from './downloadFile'
import {
  DEFAULT_DOWNLOAD_CONCURRENCY,
  DownloadError,
  type DownloadQueue,
  type DownloadQueueOptions,
  type DownloadResult,
  type DownloadTask,
} from './downloadTypes'

export { downloadFile } from './downloadFile'
export {
  DEFAULT_DOWNLOAD_CONCURRENCY,
  DEFAULT_DOWNLOAD_TIMEOUT_MS,
  DEFAULT_MAX_DOWNLOAD_BYTES,
  DownloadError,
} from './downloadTypes'
export type {
  DownloadErrorCode,
  DownloadFileOptions,
  DownloadProgress,
  DownloadQueue,
  DownloadQueueOptions,
  DownloadResult,
  DownloadTask,
} from './downloadTypes'

/** 队列条目（保存任务、控制器与结算函数） */
interface QueueEntry {
  /** 下载任务 */
  task: DownloadTask
  /** 取消控制器 */
  controller: AbortController
  /** 是否已结算 */
  settled: boolean
  /** 是否已开始 */
  started: boolean
  /** 成功回调 */
  resolve: (result: DownloadResult) => void
  /** 失败回调 */
  reject: (error: unknown) => void
}

/** 有界并发下载队列实现 */
class BoundedDownloadQueue implements DownloadQueue {
  /** 并发上限 */
  private readonly concurrency: number
  /** 进度回调 */
  private readonly onProgress?: DownloadQueueOptions['onProgress']
  /** 按 id 索引的全部条目 */
  private readonly entries = new Map<string, QueueEntry>()
  /** 等待启动的条目 */
  private readonly waiting: QueueEntry[] = []
  /** 正在运行的条目数 */
  private running = 0

  constructor(options: DownloadQueueOptions) {
    const requested = options.concurrency ?? DEFAULT_DOWNLOAD_CONCURRENCY
    this.concurrency = Math.max(1, Math.floor(requested))
    this.onProgress = options.onProgress
  }

  /** 当前任务数量 */
  get size(): number {
    return this.entries.size
  }

  /** 加入下载任务 */
  enqueue(task: DownloadTask): Promise<DownloadResult> {
    if (this.entries.has(task.id)) {
      return Promise.reject(new DownloadError('network-error', task.id, '任务 id 已存在'))
    }
    return new Promise<DownloadResult>((resolve, reject) => {
      const entry: QueueEntry = {
        task,
        controller: new AbortController(),
        settled: false,
        started: false,
        resolve,
        reject,
      }
      this.entries.set(task.id, entry)
      this.waiting.push(entry)
      this.pump()
    })
  }

  /** 取消任务（排队中直接结算，进行中则中止） */
  cancel(id: string): boolean {
    const entry = this.entries.get(id)
    if (!entry) {
      return false
    }
    if (entry.started) {
      entry.controller.abort(new DownloadError('cancelled', id, '下载已取消'))
    } else {
      const index = this.waiting.indexOf(entry)
      if (index >= 0) {
        this.waiting.splice(index, 1)
      }
      this.settle(entry, { error: new DownloadError('cancelled', id, '下载已取消') })
    }
    return true
  }

  /** 按并发上限启动排队任务 */
  private pump(): void {
    while (this.running < this.concurrency && this.waiting.length > 0) {
      const entry = this.waiting.shift()
      if (!entry || entry.settled) {
        continue
      }
      entry.started = true
      this.running += 1
      void this.run(entry)
    }
  }

  /** 执行单个任务并归还并发额度 */
  private async run(entry: QueueEntry): Promise<void> {
    try {
      const result = await downloadFile(entry.task, {
        signal: entry.controller.signal,
        onProgress: this.onProgress,
      })
      this.settle(entry, { result })
    } catch (error) {
      this.settle(entry, { error })
    } finally {
      this.running -= 1
      this.pump()
    }
  }

  /** 结算条目并移除索引 */
  private settle(entry: QueueEntry, outcome: { result: DownloadResult } | { error: unknown }): void {
    if (entry.settled) {
      return
    }
    entry.settled = true
    this.entries.delete(entry.task.id)
    if ('result' in outcome) {
      entry.resolve(outcome.result)
    } else {
      entry.reject(outcome.error)
    }
  }
}

/** 创建有界并发下载队列 */
export function createDownloadQueue(options: DownloadQueueOptions = {}): DownloadQueue {
  return new BoundedDownloadQueue(options)
}
