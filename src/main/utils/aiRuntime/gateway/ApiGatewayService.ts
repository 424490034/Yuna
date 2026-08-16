/**
 * API Gateway 服务管理
 *
 * 简化为独立 Service 类，通过 start/stop/isRunning 控制。
 * 适配：移除生命周期系统引用。
 */

import { ApiGateway } from './server'

// info P2-7: start 超时兜底（10s），避免并发 start 创建两个实例或 start 悬挂
const START_TIMEOUT_MS = 10_000

// info 带超时的 Promise（超时后 reject）
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Gateway start timeout after ${ms}ms`)),
      ms,
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

export class ApiGatewayService {
  private apiGateway: ApiGateway | null = null
  private _isRunning = false
  private port: number
  private host: string
  // info P2-7: 进行中的 start/stop promise，用于并发调用串行化
  private startPromise: Promise<void> | null = null
  private stopPromise: Promise<void> | null = null

  constructor(port?: number, host?: string) {
    this.port = port ?? (Number(process.env.GATEWAY_PORT) || 23333)
    this.host = host ?? (process.env.GATEWAY_HOST || '127.0.0.1')
  }

  async start(): Promise<void> {
    if (this._isRunning) {
      console.log('[GatewayService] 服务已在运行中')
      return
    }
    // info P2-7: 并发 start() 复用在途 promise，防止创建两个实例
    if (this.startPromise) {
      return this.startPromise
    }

    // info P2-7: 前置位标记运行中，避免并发 start 穿透检查
    this._isRunning = true
    this.startPromise = (async () => {
      try {
        this.apiGateway = new ApiGateway()
        await withTimeout(this.apiGateway.start(this.port, this.host), START_TIMEOUT_MS)
        console.log('[GatewayService] API Gateway 已激活')
      } catch (error) {
        if (this.apiGateway) {
          await this.apiGateway.stop().catch(() => {})
          this.apiGateway = null
        }
        this._isRunning = false
        throw error
      } finally {
        this.startPromise = null
      }
    })()
    return this.startPromise
  }

  async stop(): Promise<void> {
    // info P2-7: 串行化 stop，等待进行中的 start 完成再停止
    if (this.stopPromise) {
      return this.stopPromise
    }

    this.stopPromise = (async () => {
      if (this.startPromise) {
        await this.startPromise.catch(() => {})
      }
      if (this.apiGateway) {
        await this.apiGateway.stop()
        this.apiGateway = null
      }
      this._isRunning = false
      console.log('[GatewayService] API Gateway 已停用')
    })()
    try {
      await this.stopPromise
    } finally {
      this.stopPromise = null
    }
  }

  async restart(): Promise<void> {
    await this.stop()
    await this.start()
    console.log('[GatewayService] API Gateway 已重启')
  }

  isRunning(): boolean {
    return this.apiGateway?.isRunning() ?? false
  }

  getPort(): number {
    return this.port
  }

  getHost(): string {
    return this.host
  }
}
