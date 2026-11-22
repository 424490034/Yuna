// info JSONL worker 请求登记：id 生成、超时、取消、响应结算与批量失败

import {
  WorkerClientError,
  type PendingRequest,
  type WorkerClientErrorCode,
  type WorkerRequestOptions,
} from './subprocessWorkerTypes'

/** 响应消息 */
export interface WorkerResponseMessage {
  /** 请求 id */
  id?: unknown
  /** 成功结果 */
  result?: unknown
  /** 远程错误 */
  error?: unknown
}

/** 请求登记配置 */
export interface WorkerRequestRegistryOptions {
  /** 缺省请求超时毫秒 */
  defaultTimeoutMs: number
  /** stderr 尾部快照读取器 */
  stderrTail: () => string
  /** 编码出站请求 */
  encode: (id: string, method: string, params: unknown) => string
  /** 写入一行文本 */
  write: (line: string) => void
  /** 通知 worker 取消请求 */
  notifyCancel: (id: string) => void
  /** 读取是否已停止 */
  isStopped: () => boolean
}

/** JSONL worker 请求登记表 */
export class WorkerRequestRegistry {
  /** 等待中的请求表 */
  private readonly pending = new Map<string, PendingRequest>()
  /** 请求 id 序号 */
  private requestSeq = 0

  constructor(private readonly options: WorkerRequestRegistryOptions) {}

  /** 发送请求并等待关联响应 */
  send<T>(method: string, params: unknown, requestOptions: WorkerRequestOptions = {}): Promise<T> {
    if (this.options.isStopped()) {
      return Promise.reject(new WorkerClientError('stopped', `worker 已停止，无法发送 ${method}`))
    }
    const id = `req-${(this.requestSeq += 1)}`
    let line: string
    try {
      line = this.options.encode(id, method, params)
    } catch (error) {
      return Promise.reject(error)
    }
    return new Promise<T>((resolve, reject) => {
      const timeoutMs = requestOptions.timeoutMs ?? this.options.defaultTimeoutMs
      const timer = setTimeout(() => {
        this.settle(id, () => {
          reject(
            new WorkerClientError('timeout', `请求 ${method} 超时（${timeoutMs}ms）`, {
              stderrTail: this.options.stderrTail(),
            }),
          )
        }, true)
      }, timeoutMs)
      const onAbort = (): void => {
        this.settle(id, () => {
          reject(
            new WorkerClientError('cancelled', `请求 ${method} 已取消`, {
              stderrTail: this.options.stderrTail(),
            }),
          )
        }, true)
      }
      if (requestOptions.signal?.aborted) {
        clearTimeout(timer)
        reject(
          new WorkerClientError('cancelled', `请求 ${method} 已取消`, {
            stderrTail: this.options.stderrTail(),
          }),
        )
        return
      }
      requestOptions.signal?.addEventListener('abort', onAbort, { once: true })
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
        signal: requestOptions.signal,
        onAbort,
      })
      this.options.write(line)
    })
  }

  /** 路由单个响应消息 */
  handleResponse(message: WorkerResponseMessage): void {
    if (typeof message.id !== 'string') {
      return
    }
    const pending = this.pending.get(message.id)
    if (!pending) {
      return
    }
    this.settle(message.id, () => {
      if (message.error !== undefined) {
        const remote = message.error as { message?: unknown; code?: unknown }
        pending.reject(
          new WorkerClientError(
            'remote',
            typeof remote.message === 'string' ? remote.message : 'worker 返回错误',
            {
              stderrTail: this.options.stderrTail(),
              remoteCode: typeof remote.code === 'string' ? remote.code : undefined,
            },
          ),
        )
        return
      }
      pending.resolve(message.result)
    })
  }

  /** 以指定错误拒绝全部等待请求 */
  failAll(code: WorkerClientErrorCode, message: string): void {
    const tail = this.options.stderrTail()
    for (const id of [...this.pending.keys()]) {
      const pending = this.pending.get(id)
      if (!pending) {
        continue
      }
      this.settle(id, () => {
        pending.reject(new WorkerClientError(code, message, { stderrTail: tail }))
      })
    }
  }

  /** 结算单个请求 */
  private settle(id: string, action: () => void, notifyWorker = false): void {
    const pending = this.pending.get(id)
    if (!pending) {
      return
    }
    this.pending.delete(id)
    clearTimeout(pending.timer)
    pending.signal?.removeEventListener('abort', pending.onAbort)
    if (notifyWorker && !this.options.isStopped()) {
      this.options.notifyCancel(id)
    }
    action()
  }
}
