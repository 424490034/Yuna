/**
 * API Gateway HTTP 服务器
 *
 * 适配：移除 @application 引用，server 直接配置 port/host
 */

import type { Server } from 'elysia/universal/server'
import type { Server as HttpServer } from 'http'

import { type ApiGatewayApp, buildApp } from './app'

const GLOBAL_REQUEST_TIMEOUT_MS = 5 * 60_000
const GLOBAL_HEADERS_TIMEOUT_MS = GLOBAL_REQUEST_TIMEOUT_MS + 5_000
const GLOBAL_KEEPALIVE_TIMEOUT_MS = 60_000

type NodeServerInfo = Server & {
  raw?: {
    node?: { server?: HttpServer }
    ready?: () => Promise<unknown>
  }
}

export class ApiGateway {
  private app: ApiGatewayApp | null = null
  private serverInfo: NodeServerInfo | null = null
  private running = false

  async start(port?: number, host?: string): Promise<void> {
    if (this.running) {
      console.log('[Gateway] 服务已在运行中')
      return
    }

    const listenPort = port ?? (Number(process.env.GATEWAY_PORT) || 23333)
    const listenHost = host ?? (process.env.GATEWAY_HOST || '127.0.0.1')

    const app = buildApp()
    this.app = app

    return new Promise((resolve, reject) => {
      try {
        app.listen({ port: listenPort, hostname: listenHost }, (serverInfo: NodeServerInfo) => {
          this.serverInfo = serverInfo

          const http = serverInfo.raw?.node?.server
          if (http) {
            this.applyServerTimeouts(http)
          }

          const ready = serverInfo.raw?.ready
          if (typeof ready === 'function') {
            ready
              .call(serverInfo.raw)
              .then(() => {
                this.running = true
                console.log(`[Gateway] API 服务已启动: ${listenHost}:${listenPort}`)
                resolve()
              })
              .catch((error: unknown) => {
                this.cleanupFailedStart()
                reject(error instanceof Error ? error : new Error(String(error)))
              })
          } else {
            this.running = true
            console.log(`[Gateway] API 服务已启动: ${listenHost}:${listenPort}`)
            resolve()
          }
        })
      } catch (error) {
        this.cleanupFailedStart()
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private applyServerTimeouts(server: HttpServer): void {
    server.requestTimeout = GLOBAL_REQUEST_TIMEOUT_MS
    server.headersTimeout = Math.max(GLOBAL_HEADERS_TIMEOUT_MS, server.requestTimeout + 1_000)
    server.keepAliveTimeout = GLOBAL_KEEPALIVE_TIMEOUT_MS
    server.setTimeout(0)
  }

  private cleanupFailedStart(): void {
    this.running = false
    this.serverInfo = null
    this.app = null
  }

  async stop(): Promise<void> {
    if (!this.app && !this.serverInfo) return

    try {
      await this.serverInfo?.stop?.()
    } finally {
      this.running = false
      this.serverInfo = null
      this.app = null
      console.log('[Gateway] API 服务已停止')
    }
  }

  isRunning(): boolean {
    const http = this.serverInfo?.raw?.node?.server
    const result = this.running && (http?.listening ?? true)
    return result
  }
}