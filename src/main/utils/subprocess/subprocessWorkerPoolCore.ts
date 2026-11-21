// info 子进程工作池：真实 JSONL worker 的并发上限、排队、超时、崩溃重启与优雅关闭

import {
  dispatchWaiters,
  enqueueWaiter,
} from './subprocessWorkerPoolDispatchCore'
import {
  SubprocessWorkerPoolLifecycle,
  type PoolRuntimeState,
  type PoolWaiter,
} from './subprocessWorkerPoolLifecycleCore'
import {
  DEFAULT_POOL_ACQUIRE_TIMEOUT_MS,
  DEFAULT_POOL_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX_RESTART_BACKOFF_MS,
  DEFAULT_POOL_MAX_SIZE,
  DEFAULT_POOL_RESTART_BACKOFF_MS,
  SubprocessWorkerPoolError,
  type SubprocessWorkerLease,
  type SubprocessWorkerPoolOptions,
  type SubprocessWorkerPoolStatus,
} from './subprocessWorkerPoolTypes'
import {
  closeIdleWorkers,
  countBusyWorkers,
  isPoolRuntimeIdle,
} from './subprocessWorkerPoolWorkerCore'
import type { WorkerRequestOptions } from './subprocessWorkerTypes'

export {
  DEFAULT_POOL_ACQUIRE_TIMEOUT_MS,
  DEFAULT_POOL_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX_RESTART_BACKOFF_MS,
  DEFAULT_POOL_MAX_SIZE,
  DEFAULT_POOL_RESTART_BACKOFF_MS,
  SubprocessWorkerPoolError,
} from './subprocessWorkerPoolTypes'
export type {
  SubprocessWorkerLease,
  SubprocessWorkerPoolErrorCode,
  SubprocessWorkerPoolOptions,
  SubprocessWorkerPoolStatus,
} from './subprocessWorkerPoolTypes'

/** 真实子进程工作池 */
export class SubprocessWorkerPool {
  /** 运行时共享状态 */
  private readonly state: PoolRuntimeState
  /** acquire 等待超时毫秒 */
  private readonly acquireTimeoutMs: number
  /** 关闭完成回调 */
  private readonly drainResolvers: Array<() => void> = []
  /** 是否已关闭 */
  private closed = false
  /** 关闭原因 */
  private shutdownReason = 'pool shutdown'
  /** 关闭等待 Promise */
  private drainPromise: Promise<void> | undefined

  constructor(options: SubprocessWorkerPoolOptions) {
    this.acquireTimeoutMs = Math.max(
      1,
      options.acquireTimeoutMs ?? DEFAULT_POOL_ACQUIRE_TIMEOUT_MS,
    )
    this.state = {
      workerOptions: options.worker,
      maxSize: Math.max(1, Math.floor(options.maxSize ?? DEFAULT_POOL_MAX_SIZE)),
      idleTimeoutMs: Math.max(0, options.idleTimeoutMs ?? DEFAULT_POOL_IDLE_TIMEOUT_MS),
      lifecycle: new SubprocessWorkerPoolLifecycle({
        restartBackoffMs: options.restartBackoffMs ?? DEFAULT_POOL_RESTART_BACKOFF_MS,
        maxRestartBackoffMs:
          options.maxRestartBackoffMs ?? DEFAULT_POOL_MAX_RESTART_BACKOFF_MS,
      }),
      records: new Map(),
      waiters: [],
      pendingStops: new Set(),
      creating: 0,
      activeLeases: 0,
      nextWorkerId: 0,
      dispatching: false,
      isClosed: () => this.closed,
      dispatch: () => undefined,
      onSettled: () => this.finishDrainIfIdle(),
    }
    this.state.dispatch = () => dispatchWaiters(this.state)
  }

  /** 获取租约（超过上限排队） */
  acquire(): Promise<SubprocessWorkerLease> {
    if (this.closed) {
      return Promise.reject(this.closedError())
    }
    return new Promise<SubprocessWorkerLease>((resolve, reject) => {
      const waiter: PoolWaiter = { resolve, reject, settled: false }
      const timer = setTimeout(() => {
        this.state.lifecycle.noteAcquireTimeout()
        this.rejectWaiter(
          waiter,
          new SubprocessWorkerPoolError(
            'acquire-timeout',
            `等待空闲 worker 超时（${this.acquireTimeoutMs}ms）`,
          ),
        )
      }, this.acquireTimeoutMs)
      timer.unref?.()
      waiter.timer = timer
      enqueueWaiter(this.state, waiter)
    })
  }

  /** 获取租约、执行请求并自动归还 */
  async run<T = unknown>(
    method: string,
    params?: unknown,
    options?: WorkerRequestOptions,
  ): Promise<T> {
    const lease = await this.acquire()
    try {
      return await lease.request<T>(method, params, options)
    } finally {
      lease.release()
    }
  }

  /** 归还租约（幂等） */
  release(lease: SubprocessWorkerLease): void {
    lease.release()
  }

  /** 聚合状态快照 */
  status(): SubprocessWorkerPoolStatus {
    const busy = countBusyWorkers(this.state)
    const size = this.state.records.size
    return {
      maxSize: this.state.maxSize,
      size,
      busy,
      idle: size - busy,
      queued: this.state.waiters.length,
      creating: this.state.creating,
      activeLeases: this.state.activeLeases,
      ...this.state.lifecycle.snapshot(),
      shutdown: this.closed,
    }
  }

  /** 停止接收新任务并等待在途租约归还 */
  drain(reason = 'pool drain'): Promise<void> {
    if (!this.closed) {
      this.closed = true
      this.shutdownReason = reason
      const error = this.closedError()
      for (const waiter of this.state.waiters.splice(0)) {
        this.rejectWaiter(waiter, error)
      }
      closeIdleWorkers(this.state)
    }
    if (!this.drainPromise) {
      this.drainPromise = new Promise<void>((resolve) => {
        this.drainResolvers.push(resolve)
      })
      this.finishDrainIfIdle()
    }
    return this.drainPromise
  }

  /** 优雅关闭工作池 */
  shutdown(reason = 'pool shutdown'): Promise<void> {
    return this.drain(reason)
  }

  /** 失败结算等待者 */
  private rejectWaiter(waiter: PoolWaiter, error: Error): void {
    if (waiter.settled) {
      return
    }
    waiter.settled = true
    if (waiter.timer) {
      clearTimeout(waiter.timer)
      waiter.timer = undefined
    }
    const index = this.state.waiters.indexOf(waiter)
    if (index >= 0) {
      this.state.waiters.splice(index, 1)
    }
    waiter.reject(error)
  }

  /** 全部 worker 清理完成后结束 drain */
  private finishDrainIfIdle(): void {
    if (!this.closed || !isPoolRuntimeIdle(this.state)) {
      return
    }
    const resolvers = this.drainResolvers.splice(0)
    for (const resolve of resolvers) {
      resolve()
    }
  }

  /** 构造关闭错误 */
  private closedError(): SubprocessWorkerPoolError {
    return new SubprocessWorkerPoolError(
      'shutdown',
      `工作池已关闭：${this.shutdownReason}`,
    )
  }
}
