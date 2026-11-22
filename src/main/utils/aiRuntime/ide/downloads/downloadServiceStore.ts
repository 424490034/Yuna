// info 下载服务任务存储：维护活跃记录、历史边界、进度订阅与结算快照

import type { DownloadProgress } from './downloadQueueCore'
import {
  isTerminal,
  toFailure,
  toSnapshot,
} from './downloadServiceSupport'
import {
  DownloadServiceError,
  type DownloadProgressListener,
  type DownloadServiceProgress,
  type DownloadStatusRecord,
} from './downloadServiceTypes'

/** 任务存储选项 */
export interface DownloadTaskStoreOptions {
  /** 历史记录上限 */
  historyLimit: number
  /** 全局进度回调 */
  onProgress?: DownloadProgressListener
}

/** 结算输入 */
type SettleOutcome =
  | { result: DownloadStatusRecord['result'] }
  | { error: unknown }

/** 下载服务任务存储 */
export class DownloadTaskStore {
  /** 历史记录上限 */
  private readonly historyLimit: number
  /** 全局进度回调 */
  private readonly externalOnProgress?: DownloadProgressListener
  /** 活跃任务记录 */
  private readonly active = new Map<string, DownloadStatusRecord>()
  /** 已完成任务历史（最新在前） */
  private readonly recordsHistory: DownloadStatusRecord[] = []
  /** 进度监听器 */
  private readonly listeners = new Set<DownloadProgressListener>()
  /** 等待任务结算的 Promise */
  private readonly settled = new Map<string, Promise<DownloadStatusRecord>>()

  /** 创建任务存储 */
  constructor(options: DownloadTaskStoreOptions) {
    this.historyLimit = options.historyLimit
    this.externalOnProgress = options.onProgress
  }

  /** 活跃任务数量 */
  get activeCount(): number {
    return this.active.size
  }

  /** 是否存在活跃任务 */
  hasActive(id: string): boolean {
    return this.active.has(id)
  }

  /** 是否存在活跃或历史任务 */
  has(id: string): boolean {
    return this.active.has(id) || this.recordsHistory.some((item) => item.id === id)
  }

  /** 登记活跃任务与结算 Promise */
  add(record: DownloadStatusRecord, completion: Promise<DownloadStatusRecord>): void {
    this.active.set(record.id, record)
    /** 同步登记结算 Promise，保证 whenSettled 可立即获取 */
    this.settled.set(record.id, completion)
  }

  /** 查询任务状态（活跃优先，其次历史） */
  status(id: string): DownloadStatusRecord | null {
    /** 活跃记录 */
    const record = this.active.get(id)
    if (record) {
      return toSnapshot(record)
    }
    /** 历史记录 */
    const historical = this.recordsHistory.find((item) => item.id === id)
    return historical ? toSnapshot(historical) : null
  }

  /** 列出活跃任务 */
  list(): DownloadStatusRecord[] {
    return [...this.active.values()].map((record) => toSnapshot(record))
  }

  /** 列出历史任务（最新在前） */
  history(): DownloadStatusRecord[] {
    return this.recordsHistory.map((record) => toSnapshot(record))
  }

  /** 订阅进度事件并返回取消订阅函数 */
  subscribe(listener: DownloadProgressListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 等待指定任务结算 */
  whenSettled(id: string): Promise<DownloadStatusRecord> {
    /** 待结算 Promise */
    const pending = this.settled.get(id)
    if (pending) {
      return pending
    }
    /** 已结束快照 */
    const snapshot = this.status(id)
    if (snapshot && isTerminal(snapshot.status)) {
      return Promise.resolve(snapshot)
    }
    return Promise.reject(new DownloadServiceError('unknown-id', `任务不存在或仍在等待：${id}`, id))
  }

  /** 活跃任务 id 列表 */
  activeIds(): string[] {
    return [...this.active.keys()]
  }

  /** 全部待结算 Promise */
  pending(): Promise<DownloadStatusRecord>[] {
    return [...this.settled.values()]
  }

  /** 清空全部状态 */
  clear(): void {
    this.active.clear()
    this.recordsHistory.length = 0
    this.listeners.clear()
    this.settled.clear()
  }

  /** 更新进度并广播 */
  handleProgress(progress: DownloadProgress): void {
    /** 对应活跃记录 */
    const record = this.active.get(progress.id)
    if (!record) {
      return
    }
    record.status = 'downloading'
    record.startedAt ??= Date.now()
    record.receivedBytes = progress.receivedBytes
    record.totalBytes = progress.totalBytes
    record.resumed = progress.resumed
    this.emit({ ...progress, status: 'downloading' })
  }

  /** 结算任务并写入历史 */
  settle(record: DownloadStatusRecord, outcome: SettleOutcome): DownloadStatusRecord {
    /** 任务 id */
    const id = record.id
    this.active.delete(id)
    this.settled.delete(id)
    /** 结束时间戳 */
    record.finishedAt = Date.now()
    if ('result' in outcome && outcome.result) {
      /** 成功状态与结果 */
      record.status = 'completed'
      record.result = outcome.result
      record.receivedBytes = outcome.result.bytes
      record.totalBytes = outcome.result.bytes
      record.resumed = outcome.result.resumed
    } else {
      /** 失败信息 */
      const failure = toFailure('error' in outcome ? outcome.error : undefined, id)
      record.failure = failure
      record.status = failure.code === 'cancelled' ? 'cancelled' : 'failed'
    }
    /** 结算快照 */
    const snapshot = toSnapshot(record)
    if (this.historyLimit > 0) {
      this.recordsHistory.unshift(snapshot)
      if (this.recordsHistory.length > this.historyLimit) {
        this.recordsHistory.pop()
      }
    }
    return snapshot
  }

  /** 广播进度事件（监听器异常不影响下载） */
  private emit(event: DownloadServiceProgress): void {
    /** 全部监听目标 */
    const targets: Array<DownloadProgressListener | undefined> = [
      this.externalOnProgress,
      ...this.listeners,
    ]
    for (const listener of targets) {
      if (!listener) {
        continue
      }
      try {
        listener(event)
      } catch {
        // info 监听器自身异常不应中断下载
      }
    }
  }
}
