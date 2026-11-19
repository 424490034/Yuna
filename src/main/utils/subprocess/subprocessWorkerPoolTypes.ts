// info 子进程工作池公共类型、错误与缺省配置

import type { JsonlWorkerOptions, WorkerRequestOptions } from './subprocessWorkerTypes'

/** 缺省并发上限 */
export const DEFAULT_POOL_MAX_SIZE = 4

/** 缺省空闲回收时间（30 秒） */
export const DEFAULT_POOL_IDLE_TIMEOUT_MS = 30_000

/** 缺省 acquire 等待超时（15 秒） */
export const DEFAULT_POOL_ACQUIRE_TIMEOUT_MS = 15_000

/** 缺省首个重启退避（100 毫秒） */
export const DEFAULT_POOL_RESTART_BACKOFF_MS = 100

/** 缺省重启退避上限（5 秒） */
export const DEFAULT_POOL_MAX_RESTART_BACKOFF_MS = 5_000

/** 工作池错误码 */
export type SubprocessWorkerPoolErrorCode =
  | 'shutdown'
  | 'acquire-timeout'
  | 'released'
  | 'worker-exited'

/** 工作池错误 */
export class SubprocessWorkerPoolError extends Error {
  /** 错误码 */
  readonly code: SubprocessWorkerPoolErrorCode

  constructor(code: SubprocessWorkerPoolErrorCode, message: string) {
    super(message)
    this.name = 'SubprocessWorkerPoolError'
    this.code = code
  }
}

/** 工作池创建选项 */
export interface SubprocessWorkerPoolOptions {
  /** 真实 worker 启动选项 */
  worker: JsonlWorkerOptions
  /** 并发上限（缺省 4） */
  maxSize?: number
  /** 空闲回收毫秒（缺省 30 秒，0 表示不回收） */
  idleTimeoutMs?: number
  /** acquire 等待超时毫秒（缺省 15 秒） */
  acquireTimeoutMs?: number
  /** 首个重启退避毫秒（缺省 100） */
  restartBackoffMs?: number
  /** 重启退避上限毫秒（缺省 5 秒） */
  maxRestartBackoffMs?: number
}

/** 工作池租约 */
export interface SubprocessWorkerLease {
  /** 绑定的 worker 标识 */
  readonly workerId: string
  /** 是否已归还 */
  readonly released: boolean
  /** 通过租约发送请求 */
  request<T = unknown>(
    method: string,
    params?: unknown,
    options?: WorkerRequestOptions,
  ): Promise<T>
  /** 订阅 worker 意外退出 */
  onExit(handler: (reason: string) => void): () => void
  /** 归还租约（幂等） */
  release(): void
}

/** 工作池聚合状态 */
export interface SubprocessWorkerPoolStatus {
  /** 并发上限 */
  maxSize: number
  /** 当前 worker 数 */
  size: number
  /** 忙碌 worker 数 */
  busy: number
  /** 空闲 worker 数 */
  idle: number
  /** 排队中的 acquire 数 */
  queued: number
  /** 启动中的 worker 数 */
  creating: number
  /** 未归还租约数 */
  activeLeases: number
  /** 累计创建 worker 数 */
  created: number
  /** 累计意外退出数 */
  crashed: number
  /** 累计重启 worker 数 */
  restarted: number
  /** 空闲回收 worker 数 */
  idleReclaimed: number
  /** 累计请求数 */
  requests: number
  /** 累计失败请求数 */
  failures: number
  /** 累计 acquire 超时数 */
  acquireTimeouts: number
  /** 当前重启退避毫秒 */
  restartDelayMs: number
  /** 是否已进入关闭流程 */
  shutdown: boolean
}
