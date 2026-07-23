/**
 * API Gateway 服务管理
 *
 * 简化为独立 Service 类，通过 start/stop/isRunning 控制。
 * 适配：移除生命周期系统引用。
 */

import { ApiGateway } from './server'

export class ApiGatewayService {
  private apiGateway: ApiGateway | null = null
  private _isRunning = false
  private port: number
  private host: string

  constructor(port?: number, host?: string) {
    this.port = port ?? (Number(process.env.GATEWAY_PORT) || 23333)
    this.host = host ?? (process.env.GATEWAY_HOST || '127.0.0.1')
  }

  async start(): Promise<void> {
    if (this._isRunning) {
      console.log('[GatewayService] 服务已在运行中')
      return
    }

    try {
      this.apiGateway = new ApiGateway()
      await this.apiGateway.start(this.port, this.host)
      this._isRunning = true
      console.log('[GatewayService] API Gateway 已激活')
    } catch (error) {
      if (this.apiGateway) {
        await this.apiGateway.stop().catch(() => {})
        this.apiGateway = null
      }
      this._isRunning = false
      throw error
    }
  }

  async stop(): Promise<void> {
    if (this.apiGateway) {
      await this.apiGateway.stop()
      this.apiGateway = null
    }
    this._isRunning = false
    console.log('[GatewayService] API Gateway 已停用')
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