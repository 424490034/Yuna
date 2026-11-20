// info JSONL 子进程客户端：真实 spawn、请求 id 关联、超时、取消、stderr 尾部与退出清理
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'

import {
  DEFAULT_STDERR_TAIL_BYTES,
  DEFAULT_WORKER_REQUEST_TIMEOUT_MS,
  type ControlMessage,
  type JsonlWorkerOptions,
  type RequestMessage,
  type WorkerClientErrorCode,
  type WorkerRequestOptions,
} from './subprocessWorkerTypes'
import { JsonlLineBuffer, StderrTail } from './subprocessWorkerStreams'
import { WorkerRequestRegistry } from './subprocessWorkerRequests'
import { WorkerSecurityController } from './subprocessWorkerSecurity'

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
  /** 缺省请求超时 */
  private readonly defaultTimeoutMs: number
  /** 标准输出行缓冲 */
  private readonly stdout: JsonlLineBuffer
  /** 标准错误尾部 */
  private readonly stderr: StderrTail
  /** 安全控制器 */
  private readonly security: WorkerSecurityController
  /** 请求登记表 */
  private readonly requests: WorkerRequestRegistry
  /** 是否已停止 */
  private stopped = false

  constructor(options: JsonlWorkerOptions) {
    this.defaultTimeoutMs = options.requestTimeoutMs ?? DEFAULT_WORKER_REQUEST_TIMEOUT_MS
    this.stdout = new JsonlLineBuffer((line) => this.handleLine(line))
    this.stderr = new StderrTail(options.stderrTailBytes ?? DEFAULT_STDERR_TAIL_BYTES)
    this.security = new WorkerSecurityController({
      security: options.security,
      stderrTail: () => this.stderr.value,
    })
    const spawnConfig = this.security.prepareSpawn({
      command: options.command,
      args: options.args,
      cwd: options.cwd,
      env: options.env,
    })
    this.child = spawn(options.command, [...(options.args ?? [])], {
      cwd: options.cwd,
      env: spawnConfig.env,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: spawnConfig.detached,
    })
    this.child.stdout.setEncoding('utf8')
    this.child.stderr.setEncoding('utf8')
    this.child.stdout.on('data', (chunk: string) => this.stdout.push(chunk))
    this.child.stderr.on('data', (chunk: string) => this.stderr.push(chunk))
    this.child.once('error', (error) => this.failAll('spawn', `worker 启动失败：${error.message}`))
    this.child.once('close', (code, signal) => this.handleExit(code, signal))
    this.requests = new WorkerRequestRegistry({
      defaultTimeoutMs: this.defaultTimeoutMs,
      stderrTail: () => this.stderr.value,
      encode: (id, method, params) => this.security.encodeRequest(id, method, params),
      write: (line) => this.writeLine(line),
      notifyCancel: (id) => this.writeQuiet({ type: 'cancel', id }),
      isStopped: () => this.stopped,
    })
    this.security.startAuth((message) => this.writeQuiet(message))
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
    return this.security.waitAuth().then(() => this.requests.send<T>(method, params, options))
  }

  /** 停止子进程并拒绝所有等待请求 */
  async stop(): Promise<void> {
    if (this.stopped && !this.running) {
      return
    }
    this.stopped = true
    this.security.dispose()
    this.failAll('stopped', 'worker 已停止')
    await this.security.terminate({
      child: this.child,
      sendShutdown: () => this.writeQuiet({ type: 'shutdown' }),
      waitForExit: (timeoutMs) => this.waitForExit(timeoutMs),
    })
    this.child.stdin.destroy()
  }

  /** 处理一行响应 */
  private handleLine(line: string): void {
    const outcome = this.security.handleLine(line)
    if (outcome.action === 'consumed') {
      return
    }
    if (outcome.action === 'failure') {
      const error = outcome.error
      this.failAll(error?.code ?? 'security', error?.message ?? '子进程安全校验失败')
      void this.stop()
      return
    }
    if (outcome.message) {
      this.requests.handleResponse(outcome.message)
    }
  }

  /** 子进程退出时拒绝全部等待请求 */
  private handleExit(code: number | null, signal: NodeJS.Signals | null): void {
    const reason = signal ? `信号 ${signal}` : `退出码 ${String(code)}`
    this.failAll('exited', `worker 已退出（${reason}）`)
    this.stopped = true
  }

  /** 以指定错误拒绝全部等待请求 */
  private failAll(code: WorkerClientErrorCode, message: string): void {
    this.requests.failAll(code, message)
    this.security.fail(code, message)
  }

  /** 尽力写入一行 JSON（关闭后忽略） */
  private writeQuiet(message: RequestMessage | ControlMessage): void {
    try {
      this.writeLine(this.security.encodeControl(message))
    } catch {
      return
    }
  }

  /** 写入一行文本（关闭后忽略） */
  private writeLine(line: string): void {
    if (!this.child.stdin.writable) {
      return
    }
    try {
      this.child.stdin.write(`${line}\n`)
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
