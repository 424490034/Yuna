// info 子进程工作池租约：请求路由、退出通知与幂等归还

import { WorkerClientError } from './subprocessWorkerCore'
import type { PoolWorkerRecord } from './subprocessWorkerPoolLifecycleCore'
import {
  SubprocessWorkerPoolError,
  type SubprocessWorkerLease,
} from './subprocessWorkerPoolTypes'
import type { WorkerRequestOptions } from './subprocessWorkerTypes'

/** 租约运行时回调 */
export interface SubprocessWorkerLeaseRuntime {
  /** 请求成功 */
  onRequestSucceeded(): void
  /** 请求失败 */
  onRequestFailed(): void
  /** worker 意外退出 */
  onWorkerExit(record: PoolWorkerRecord, reason: string): void
  /** 归还租约 */
  onRelease(record: PoolWorkerRecord): void
}

/** 创建绑定真实 worker 的租约 */
export function createSubprocessWorkerLease(
  record: PoolWorkerRecord,
  runtime: SubprocessWorkerLeaseRuntime,
): SubprocessWorkerLease {
  /** 是否已归还 */
  let released = false
  /** 本租约登记的退出监听 */
  const exitHandlers = new Set<(reason: string) => void>()

  /** 同时从租约与 worker 记录移除监听 */
  const detach = (handler: (reason: string) => void): void => {
    exitHandlers.delete(handler)
    record.exitHandlers.delete(handler)
  }

  return {
    workerId: record.id,
    get released(): boolean {
      return released
    },
    request<T = unknown>(
      method: string,
      params?: unknown,
      options?: WorkerRequestOptions,
    ): Promise<T> {
      if (released) {
        return Promise.reject(
          new SubprocessWorkerPoolError('released', `worker ${record.id} 租约已归还`),
        )
      }
      if (record.dead) {
        return Promise.reject(
          new SubprocessWorkerPoolError('worker-exited', `worker ${record.id} 已退出`),
        )
      }
      return record.client.request<T>(method, params, options).then(
        (value) => {
          runtime.onRequestSucceeded()
          return value
        },
        (error: unknown) => {
          runtime.onRequestFailed()
          if (
            error instanceof WorkerClientError &&
            (error.code === 'exited' || error.code === 'spawn')
          ) {
            runtime.onWorkerExit(record, error.message)
          }
          throw error
        },
      )
    },
    onExit(handler: (reason: string) => void): () => void {
      if (released) {
        return () => undefined
      }
      if (record.dead) {
        handler(`worker ${record.id} 已退出`)
        return () => undefined
      }
      exitHandlers.add(handler)
      record.exitHandlers.add(handler)
      return () => detach(handler)
    },
    release(): void {
      if (released) {
        return
      }
      released = true
      for (const handler of exitHandlers) {
        record.exitHandlers.delete(handler)
      }
      exitHandlers.clear()
      runtime.onRelease(record)
    },
  }
}
