// info JSONL 子进程客户端：真实 spawn、请求 id 关联、超时、取消、stderr 尾部与退出清理
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'

import {
  DEFAULT_STDERR_TAIL_BYTES,
  DEFAULT_WORKER_REQUEST_TIMEOUT_MS,
  WorkerClientError,
  type ControlMessage,
  type JsonlWorkerOptions,
  type PendingRequest,
  type RequestMessage,
  type WorkerClientErrorCode,
  type WorkerRequestOptions,
} from './subprocessWorkerTypes'
import { JsonlLineBuffer, StderrTail } from './subprocessWorkerStreams'

export {
  DEFAULT_STDERR_TAIL_BYTES,
  DEFAULT_WORKER_REQUEST_TIMEOUT_MS,
  WorkerClientError,
} from './subprocessWorkerTypes'
export type {
  JsonlWorkerOptions,
  WorkerClientErrorCode,
  WorkerRequestOptions,
} from './subprocessWorkerTypes'

/** 真实子进程 JSONL 客户端 */
export class JsonlWorkerClient {
  /** 子进程实例 */
  private readonly child: ChildProcessWithoutNullStreams
  /** 等待中的请求表 */
  private readonly pending = new Map<string, PendingRequest>()
  /** 缺省请求超时 */
  private readonly defaultTimeoutMs: number
  /** 标准输出行缓冲 */
  private readonly stdout: JsonlLineBuffer
  /** 标准错误尾部 */
  private readonly stderr: StderrTail
  /** 请求 id 序号 */
  private requestSeq = 0
  /** 是否已停止 */
  private stopped = false

  constructor(options: JsonlWorkerOptions) {
    this.defaultTimeoutMs = options.requestTimeoutMs ?? DEFAULT_WORKER_REQUEST_TIMEOUT_MS
    this.stdout = new JsonlLineBuffer((line) => this.handleLine(line))
    this.stderr = new StderrTail(options.stderrTailBytes ?? DEFAULT_STDERR_TAIL_BYTES)
    this.child = spawn(options.command, [...(options.args ?? [])], {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child.stdout.setEncoding('utf8')
    this.child.stderr.setEncoding('utf8')
    this.child.stdout.on('data', (chunk: string) => this.stdout.push(chunk))
    this.child.stderr.on('data', (chunk: string) => this.stderr.push(chunk))
    this.child.once('error', (error) => this.failAll('spawn', `worker 启动失败：${error.message}`))
    this.child.once('close', (code, signal) => this.handleExit(code, signal))
  }
  /** 子进程 id */
  get pid(): number | undefined {
    return this.child.pid
  }
  /** 当前是否仍在运行 */
  get running(): boolean {
    return !this.stopped && this.child.exitCode === null && this.child.signalCode === null
  }
  /** stderr 尾部快照 */
  get stderrTail(): string {
    return this.stderr.value
  }
  /** 发送请求并等待关联响应 */
  request<T = unknown>(
    method: string,
    params?: unknown,
    options: WorkerRequestOptions = {},
  ): Promise<T> {
    if (this.stopped) {
      return Promise.reject(new WorkerClientError('stopped', `worker 已停止，无法发送 ${method}`))
    }
    const id = `req-${(this.requestSeq += 1)}`
    return new Promise<T>((resolve, reject) => {
      const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs
      const timer = setTimeout(() => {
        this.completeRequest(id, () => {
          reject(
            new WorkerClientError('timeout', `请求 ${method} 超时（${timeoutMs}ms）`, {
              stderrTail: this.stderr.value,
            }),
          )
        }, true)
      }, timeoutMs)
      const onAbort = (): void => {
        this.completeRequest(id, () => {
          reject(
            new WorkerClientError('cancelled', `请求 ${method} 已取消`, {
              stderrTail: this.stderr.value,
            }),
          )
        }, true)
      }
      if (options.signal?.aborted) {
        clearTimeout(timer)
        reject(
          new WorkerClientError('cancelled', `请求 ${method} 已取消`, {
            stderrTail: this.stderr.value,
          }),
        )
        return
      }
      options.signal?.addEventListener('abort', onAbort, { once: true })
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
        signal: options.signal,
        onAbort,
      })
      this.writeQuiet({ id, method, params })
    })
  }
  /** 停止子进程并拒绝所有等待请求 */
  async stop(): Promise<void> {
    if (this.stopped && !this.running) {
      return
    }
    this.stopped = true
    this.failAll('stopped', 'worker 已停止')
    if (this.child.exitCode === null && this.child.signalCode === null) {
      this.writeQuiet({ type: 'shutdown' })
      if (!(await this.waitForExit(500))) {
        this.child.kill('SIGTERM')
        if (!(await this.waitForExit(500))) {
          this.child.kill('SIGKILL')
        }
      }
    }
    this.child.stdin.destroy()
  }

  /** 处理一行响应 */
  private handleLine(line: string): void {
    if (line.trim().length === 0) {
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      return
    }
    if (typeof parsed !== 'object' || parsed === null) {
      return
    }
    const message = parsed as { id?: unknown; result?: unknown; error?: unknown }
    if (typeof message.id !== 'string') {
      return
    }
    const pending = this.pending.get(message.id)
    if (!pending) {
      return
    }
    this.completeRequest(message.id, () => {
      if (message.error !== undefined) {
        const remote = message.error as { message?: unknown; code?: unknown }
        pending.reject(
          new WorkerClientError(
            'remote',
            typeof remote.message === 'string' ? remote.message : 'worker 返回错误',
            {
              stderrTail: this.stderr.value,
              remoteCode: typeof remote.code === 'string' ? remote.code : undefined,
            },
          ),
        )
        return
      }
      pending.resolve(message.result)
    })
  }

  /** 结算单个请求 */
  private completeRequest(id: string, action: () => void, notifyWorker = false): void {
    const pending = this.pending.get(id)
    if (!pending) {
      return
    }
    this.pending.delete(id)
    clearTimeout(pending.timer)
    pending.signal?.removeEventListener('abort', pending.onAbort)
    if (notifyWorker && !this.stopped) {
      this.writeQuiet({ type: 'cancel', id })
    }
    action()
  }

  /** 子进程退出时拒绝全部等待请求 */
  private handleExit(code: number | null, signal: NodeJS.Signals | null): void {
    const reason = signal ? `信号 ${signal}` : `退出码 ${String(code)}`
    this.failAll('exited', `worker 已退出（${reason}）`)
    this.stopped = true
  }

  /** 以指定错误拒绝全部等待请求 */
  private failAll(code: WorkerClientErrorCode, message: string): void {
    const tail = this.stderr.value
    for (const id of [...this.pending.keys()]) {
      const pending = this.pending.get(id)
      if (!pending) {
        continue
      }
      this.completeRequest(id, () => {
        pending.reject(new WorkerClientError(code, message, { stderrTail: tail }))
      })
    }
  }

  /** 尽力写入一行 JSON（关闭后忽略） */
  private writeQuiet(message: RequestMessage | ControlMessage): void {
    if (!this.child.stdin.writable) {
      return
    }
    try {
      this.child.stdin.write(`${JSON.stringify(message)}\n`)
    } catch {
      return
    }
  }

  /** 等待子进程退出（超时返回 false） */
  private waitForExit(timeoutMs: number): Promise<boolean> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) {
      return Promise.resolve(true)
    }
    return new Promise<boolean>((resolve) => {
      const finish = (value: boolean): void => {
        clearTimeout(timer)
        this.child.off('close', onClose)
        resolve(value)
      }
      const onClose = (): void => finish(true)
      const timer = setTimeout(() => finish(false), timeoutMs)
      timer.unref?.()
      this.child.once('close', onClose)
    })
  }
}
