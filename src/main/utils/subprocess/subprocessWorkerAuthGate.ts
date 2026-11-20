// info JSONL worker 认证门：握手状态、等待 Promise 与超时清理

import type { WorkerClientError, WorkerClientErrorCode } from './subprocessWorkerTypes'

/** 认证门配置 */
export interface WorkerAuthGateConfig {
  /** 是否要求认证 */
  required: boolean
  /** 握手超时毫秒 */
  timeoutMs: number
  /** 发送认证消息 */
  send: () => void
  /** 构造客户端错误 */
  createError: (code: WorkerClientErrorCode, message: string) => WorkerClientError
}

/** 认证门 */
export class WorkerAuthGate {
  /** 当前状态 */
  private state: 'disabled' | 'pending' | 'ready' | 'failed' = 'disabled'
  /** 等待握手的 Promise */
  private promise: Promise<void> = Promise.resolve()
  /** 握手成功回调 */
  private resolveAuth: () => void = () => undefined
  /** 握手失败回调 */
  private rejectAuth: (error: Error) => void = () => undefined
  /** 握手超时定时器 */
  private timer: NodeJS.Timeout | undefined

  constructor(config: WorkerAuthGateConfig) {
    if (!config.required) {
      return
    }
    this.state = 'pending'
    this.promise = new Promise<void>((resolve, reject) => {
      this.resolveAuth = resolve
      this.rejectAuth = reject
    })
    this.timer = setTimeout(
      () => this.fail(config.createError('auth', '认证握手超时')),
      config.timeoutMs,
    )
    this.timer.unref?.()
    config.send()
  }

  /** 等待握手完成 */
  wait(): Promise<void> {
    return this.promise
  }

  /** 标记握手成功 */
  markReady(): void {
    if (this.state !== 'pending') {
      return
    }
    this.state = 'ready'
    this.clearTimer()
    this.resolveAuth()
  }

  /** 标记握手失败 */
  fail(error: Error): void {
    if (this.state !== 'pending') {
      return
    }
    this.state = 'failed'
    this.clearTimer()
    this.rejectAuth(error)
  }

  /** 清理超时定时器 */
  dispose(): void {
    this.clearTimer()
  }

  /** 清理超时定时器 */
  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
  }
}
