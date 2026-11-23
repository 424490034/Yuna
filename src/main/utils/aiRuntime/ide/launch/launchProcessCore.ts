// info 单个启动进程：状态跟踪、输出捕获、超时终止、优雅停止与退出清理

import { type ChildProcess } from 'node:child_process'

import {
  type LaunchExitResult,
  type LaunchProcessState,
} from './launchBrokerTypes'
import { type NormalizedLaunchRequest } from './launchTypes'
import {
  BoundedTail,
  killLaunchProcess,
  type LaunchProcessInit,
  type LaunchSettleInput,
} from './launchProcessSupport'

export type { LaunchExitResult, LaunchProcessOptions, LaunchProcessState } from './launchBrokerTypes'

/** 真实启动进程句柄 */
export class LaunchProcess {
  /** 进程标识 */
  readonly id: string
  /** 启动时间毫秒 */
  readonly startedAt: number
  /** 归一化启动请求 */
  readonly request: NormalizedLaunchRequest
  /** 子进程实例 */
  private readonly child: ChildProcess
  /** 停止优雅等待毫秒 */
  private readonly stopGraceMs: number
  /** 是否启用进程树终止 */
  private readonly terminateTree: boolean
  /** 标准输出缓冲 */
  private readonly stdoutBuffer: BoundedTail
  /** 标准错误缓冲 */
  private readonly stderrBuffer: BoundedTail
  /** 当前状态 */
  private statusValue: LaunchProcessState = 'running'
  /** 是否已超时 */
  private timedOut = false
  /** 是否已请求停止 */
  private stopRequested = false
  /** 是否已结算 */
  private settled = false
  /** 退出结果 */
  private exitResult: LaunchExitResult | undefined
  /** 退出结果 Promise */
  private readonly exitPromise: Promise<LaunchExitResult>
  /** 退出结果 resolver */
  private resolveExit: (result: LaunchExitResult) => void = () => undefined
  /** 超时定时器 */
  private timeoutTimer: NodeJS.Timeout | undefined
  /** 进行中的终止 Promise */
  private terminating: Promise<LaunchExitResult> | undefined
  /** 输出块回调 */
  private readonly onOutput: ((channel: 'stdout' | 'stderr', chunk: string) => void) | undefined

  constructor(init: LaunchProcessInit) {
    this.id = init.id
    this.request = init.request
    this.child = init.child
    this.stopGraceMs = init.stopGraceMs
    this.terminateTree = init.terminateTree
    this.onOutput = init.onOutput
    this.stdoutBuffer = new BoundedTail(init.maxOutputChars)
    this.stderrBuffer = new BoundedTail(init.maxOutputChars)
    this.startedAt = Date.now()
    this.exitPromise = new Promise<LaunchExitResult>((resolve) => {
      this.resolveExit = resolve
    })
    this.attach()
  }

  /** 子进程 pid */
  get pid(): number | undefined {
    return this.child.pid
  }

  /** 当前进程状态 */
  get status(): LaunchProcessState {
    return this.statusValue
  }

  /** 标准输出尾部 */
  get stdout(): string {
    return this.stdoutBuffer.value
  }

  /** 标准错误尾部 */
  get stderr(): string {
    return this.stderrBuffer.value
  }

  /** 是否仍在运行 */
  get running(): boolean {
    return !this.settled
  }

  /** 已结算的退出结果 */
  get result(): LaunchExitResult | undefined {
    return this.exitResult
  }

  /** 等待进程退出 */
  wait(): Promise<LaunchExitResult> {
    return this.exitPromise
  }

  /** 优雅停止进程（必要时强制终止） */
  async stop(): Promise<LaunchExitResult> {
    this.stopRequested = true
    if (this.settled) {
      return this.exitPromise
    }
    return this.terminate()
  }

  /** 绑定输出与退出监听 */
  private attach(): void {
    this.child.stdout?.setEncoding('utf8')
    this.child.stderr?.setEncoding('utf8')
    this.child.stdout?.on('data', (chunk: string) => this.handleOutput('stdout', chunk))
    this.child.stderr?.on('data', (chunk: string) => this.handleOutput('stderr', chunk))
    this.child.once('error', (error: Error) =>
      this.settle({ code: null, signal: null, error: error.message }),
    )
    this.child.once('close', (code: number | null, signal: NodeJS.Signals | null) =>
      this.settle({ code, signal }),
    )
    this.timeoutTimer = setTimeout(() => this.handleTimeout(), this.request.timeoutMs)
    this.timeoutTimer.unref?.()
  }

  /** 输出块进入有界尾部缓冲，并可选通知实时订阅者 */
  private handleOutput(channel: 'stdout' | 'stderr', chunk: string): void {
    if (channel === 'stdout') {
      this.stdoutBuffer.push(chunk)
    } else {
      this.stderrBuffer.push(chunk)
    }
    if (this.onOutput) {
      try {
        this.onOutput(channel, chunk)
      } catch {
        // info 订阅者异常不得中断进程输出采集
      }
    }
  }

  /** 超时后发起终止 */
  private handleTimeout(): void {
    if (this.settled) {
      return
    }
    this.timedOut = true
    void this.terminate()
  }

  /** 复用进行中的终止流程 */
  private terminate(): Promise<LaunchExitResult> {
    if (!this.terminating) {
      this.terminating = this.runTermination()
    }
    return this.terminating
  }

  /** 依次发送终止与强制终止信号 */
  private async runTermination(): Promise<LaunchExitResult> {
    if (this.settled) {
      return this.exitPromise
    }
    this.statusValue = 'stopping'
    this.clearTimeoutTimer()
    if (this.child.exitCode !== null || this.child.signalCode !== null) {
      return this.exitPromise
    }
    await killLaunchProcess(this.child, 'SIGTERM', this.terminateTree)
    if (await this.waitForExit(this.stopGraceMs)) {
      return this.exitPromise
    }
    await killLaunchProcess(this.child, 'SIGKILL', this.terminateTree)
    await this.waitForExit(this.stopGraceMs)
    return this.exitPromise
  }

  /** 等待退出（超时返回 false） */
  private waitForExit(timeoutMs: number): Promise<boolean> {
    if (this.settled) {
      return Promise.resolve(true)
    }
    return new Promise<boolean>((resolve) => {
      const finish = (value: boolean): void => {
        clearTimeout(timer)
        resolve(value)
      }
      const timer = setTimeout(() => finish(false), timeoutMs)
      timer.unref?.()
      void this.exitPromise.then(() => finish(true))
    })
  }

  /** 结算进程退出 */
  private settle(input: LaunchSettleInput): void {
    if (this.settled) {
      return
    }
    this.settled = true
    this.clearTimeoutTimer()
    const durationMs = Date.now() - this.startedAt
    this.statusValue = this.resolveStatus(input)
    this.cleanup()
    const stopped = this.stopRequested && !this.timedOut
    this.exitResult = {
      code: input.code,
      signal: input.signal,
      timedOut: this.timedOut,
      stopped,
      durationMs,
      error: input.error,
    }
    this.resolveExit(this.exitResult)
  }

  /** 根据退出原因解析状态 */
  private resolveStatus(input: LaunchSettleInput): LaunchProcessState {
    if (this.timedOut) {
      return 'timed-out'
    }
    if (this.stopRequested) {
      return 'stopped'
    }
    if (input.error !== undefined) {
      return 'failed'
    }
    if (input.code !== null && input.code !== 0) {
      return 'failed'
    }
    return 'exited'
  }

  /** 清理监听器与流资源 */
  private cleanup(): void {
    this.child.stdout?.removeAllListeners('data')
    this.child.stderr?.removeAllListeners('data')
    this.child.removeAllListeners('error')
    this.child.removeAllListeners('close')
    this.child.stdout?.destroy()
    this.child.stderr?.destroy()
  }

  /** 清理超时定时器 */
  private clearTimeoutTimer(): void {
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer)
      this.timeoutTimer = undefined
    }
  }
}
