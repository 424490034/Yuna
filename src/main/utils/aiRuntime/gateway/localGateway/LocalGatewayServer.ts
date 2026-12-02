// info 单实例本地模型网关服务：独立端口监听与生命周期控制

import type { Server } from 'elysia/universal/server';
import type { Server as HttpServer } from 'http';

import { buildPinnedGatewayApp, type PinnedGatewayAppOptions } from './localGatewayApp';

// info 服务 ready 超时（10s），防止监听悬挂
const READY_TIMEOUT_MS = 10_000;

// info 全局请求超时（5 分钟，兼容长推理）
const GLOBAL_REQUEST_TIMEOUT_MS = 5 * 60_000;

// info headers 超时（请求超时 + 5s）
const GLOBAL_HEADERS_TIMEOUT_MS = GLOBAL_REQUEST_TIMEOUT_MS + 5_000;

// info keep-alive 超时
const GLOBAL_KEEPALIVE_TIMEOUT_MS = 60_000;

// info 带超时的 Promise（超时后 reject）
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // info 超时定时器
    const timer = setTimeout(
      () => reject(new Error(`Local gateway ready timeout after ${ms}ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

// info Elysia 底层 Node Server 形状
type NodeServerInfo = Server & {
  raw?: {
    node?: { server?: HttpServer };
    ready?: () => Promise<unknown>;
  };
};

// info 单实例本地模型网关服务
export class LocalGatewayServer {
  // info Elysia 应用实例
  private app: ReturnType<typeof buildPinnedGatewayApp> | null = null;
  // info 底层 server 信息
  private serverInfo: NodeServerInfo | null = null;
  // info 监听状态
  private running = false;

  // info 启动监听
  async start(
    options: PinnedGatewayAppOptions & { port: number },
  ): Promise<void> {
    if (this.running) return;

    // info 局域网开关决定绑定地址
    const listenHost = options.lanEnabled ? '0.0.0.0' : '127.0.0.1';
    // info 端口
    const listenPort = options.port;
    // info 构建应用
    const app = buildPinnedGatewayApp(options);
    this.app = app;

    return new Promise((resolve, reject) => {
      try {
        app.listen(
          { port: listenPort, hostname: listenHost },
          (serverInfo: NodeServerInfo) => {
            this.serverInfo = serverInfo;
            // info 应用请求超时设置
            const http = serverInfo.raw?.node?.server;
            if (http) this.applyServerTimeouts(http);

            // info ready 钩子存在时等待就绪
            const ready = serverInfo.raw?.ready;
            if (typeof ready === 'function') {
              withTimeout(
                Promise.resolve(ready.call(serverInfo.raw)),
                READY_TIMEOUT_MS,
              )
                .then(() => {
                  this.running = true;
                  resolve();
                })
                .catch((error: unknown) => {
                  void this.serverInfo?.stop?.().catch(() => {});
                  this.cleanupFailedStart();
                  reject(
                    error instanceof Error ? error : new Error(String(error)),
                  );
                });
            } else {
              this.running = true;
              resolve();
            }
          },
        );
      } catch (error) {
        this.cleanupFailedStart();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  // info 应用 Node 原生请求超时
  private applyServerTimeouts(server: HttpServer): void {
    server.requestTimeout = GLOBAL_REQUEST_TIMEOUT_MS;
    server.headersTimeout = Math.max(
      GLOBAL_HEADERS_TIMEOUT_MS,
      server.requestTimeout + 1_000,
    );
    server.keepAliveTimeout = GLOBAL_KEEPALIVE_TIMEOUT_MS;
    server.setTimeout(0);
  }

  // info 启动失败清理
  private cleanupFailedStart(): void {
    this.running = false;
    this.serverInfo = null;
    this.app = null;
  }

  // info 停止监听
  async stop(): Promise<void> {
    if (!this.app && !this.serverInfo) return;
    try {
      await this.serverInfo?.stop?.();
    } finally {
      this.running = false;
      this.serverInfo = null;
      this.app = null;
    }
  }

  // info 是否正在监听
  isRunning(): boolean {
    const http = this.serverInfo?.raw?.node?.server;
    return this.running && (http?.listening ?? true);
  }
}
