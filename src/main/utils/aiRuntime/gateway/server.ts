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
// info P2-7: 服务 ready 超时（10s），防止 app.listen 回调后 ready 永不 resolve 导致 start 悬挂
const READY_TIMEOUT_MS = 10_000

// info 带超时的 Promise（超时后 reject）
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Gateway ready timeout after ${ms}ms`)),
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
            withTimeout(
              Promise.resolve(ready.call(serverInfo.raw)),
              READY_TIMEOUT_MS,
            )
              .then(() => {
                this.running = true
                console.log(`[Gateway] API 服务已启动: ${listenHost}:${listenPort}`)
                resolve()
              })
              .catch((error: unknown) => {
                // info P2-7: 超时或失败时尽力停止已绑定的服务器，避免端口泄漏
                void this.serverInfo?.stop?.().catch(() => {})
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