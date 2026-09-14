// info MCP OAuth 回调服务器
// info 启动本地 HTTP server 接收 OAuth 授权码回调

import http from 'node:http';
import { URL } from 'node:url';
import type EventEmitter from 'events';
import type { OAuthCallbackServerOptions } from './types';
import { aiLogger } from '../../../logger';

// info 成功页面 HTML
const SUCCESS_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>授权成功</title><style>body{font-family:sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;background:#f0f2f5}.card{background:#fff;padding:40px;border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.1);text-align:center}h2{color:#52c41a;margin:0 0 8px}p{color:#666;margin:0}</style></head><body><div class="card"><h2>✓ 授权成功</h2><p>你可以关闭此窗口，返回应用程序继续操作。</p></div></body></html>`;

// info 错误页面 HTML
const ERROR_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>授权失败</title><style>body{font-family:sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;background:#f0f2f5}.card{background:#fff;padding:40px;border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.1);text-align:center}h2{color:#ff4d4f;margin:0 0 8px}p{color:#666;margin:0}</style></head><body><div class="card"><h2>✗ 授权失败</h2><p>授权码无效或已过期，请重试。</p></div></body></html>`;

// info OAuth 回调服务器
export class OAuthCallbackServer {
  private server: http.Server | null = null;
  private port: number;
  private path: string;
  private events: EventEmitter;
  private authError: string | null = null;
  private closed = false;
  // info state 期望值提供器（防 CSRF，回调时求值；未注入或尚未生成时跳过校验）
  private expectedStateProvider: (() => string | null) | null = null;

  constructor(options: OAuthCallbackServerOptions) {
    this.port = options.port;
    this.path = options.path;
    this.events = options.events;
  }

  // info 注入 state 期望值提供器（provider 生成 state 后由调用方接线）
  setExpectedStateProvider(provider: () => string | null): void {
    this.expectedStateProvider = provider;
  }

  // info 启动服务器(开始监听)
  async start(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        if (!req.url) {
          res.writeHead(400);
          res.end('Bad Request');
          return;
        }

        const parsed = new URL(req.url, `http://localhost:${this.port}`);
        if (parsed.pathname !== this.path) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }

        // info state 强校验（防 CSRF）：SDK 携带 state 到授权 URL，回调必须原样返回（对齐参考实现严格校验）
        const expectedState = this.expectedStateProvider?.() ?? null;
        if (expectedState && parsed.searchParams.get('state') !== expectedState) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(ERROR_HTML);
          this.events.emit('error', 'state 校验失败');
          return;
        }

        const code = parsed.searchParams.get('code');
        const error = parsed.searchParams.get('error');

        if (error) {
          this.authError = error;
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(ERROR_HTML);
          this.events.emit('error', error);
          return;
        }

        if (!code) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(ERROR_HTML);
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(SUCCESS_HTML);
        this.events.emit('code', code);
      });

      this.server.listen(this.port, '127.0.0.1', () => {
        const addr = this.server?.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
          aiLogger.info(`[OAuthCallback] 回调服务器已启动: 127.0.0.1:${this.port}${this.path}`);
        }
        resolve();
      });

      this.server.on('error', (err) => {
        aiLogger.error(`[OAuthCallback] 服务器错误: ${err.message}`);
        reject(err);
      });
    });
  }

  // info 等待授权码(通过事件发射器)
  async waitForAuthCode(timeoutMs: number = 300_000): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.events.removeAllListeners();
        reject(new Error(`OAuth 授权超时(${timeoutMs / 1000}s)`));
      }, timeoutMs);

      this.events.once('code', (code: string) => {
        clearTimeout(timer);
        resolve(code);
      });

      this.events.once('error', (error: string) => {
        clearTimeout(timer);
        reject(new Error(`OAuth 授权失败: ${error}`));
      });
    });
  }

  // info 获取实际监听端口
  getPort(): number {
    return this.port;
  }

  // info 获取完整回调 URL
  getCallbackUrl(): string {
    return `http://127.0.0.1:${this.port}${this.path}`;
  }

  // info 关闭服务器
  async close(): Promise<void> {
    if (this.closed || !this.server) {
      return;
    }
    this.closed = true;
    return new Promise<void>((resolve) => {
      this.server?.close(() => {
        aiLogger.info('[OAuthCallback] 回调服务器已关闭');
        resolve();
      });
    });
  }
}

