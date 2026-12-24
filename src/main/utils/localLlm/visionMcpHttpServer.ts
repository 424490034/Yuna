/**
 * 本地视觉理解对外 HTTP MCP 服务（Streamable HTTP 无状态 JSON 模式，监听 127.0.0.1）。
 * 单条或多条 JSON-RPC POST 请求通过官方内存传输交给 MCP Server 处理并以 application/json 返回。
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createVisionMcpServer, type VisionMcpHandlers } from './visionMcp';

// 运行中的 HTTP MCP 服务句柄
export interface VisionMcpHttpHandle {
  port: number;
  url: string;
  stop: () => Promise<void>;
}

// 读取请求 JSON body（限制最大 60MB 兼容图片 base64 载荷）
function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 60 * 1024 * 1024) {
        reject(new Error('请求体超过 60MB 大小上限'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    req.on('error', reject);
  });
}

// 通过一对内存管道把 JSON-RPC 消息交给 MCP Server 并收集对应响应
async function processRpcPayload(handlers: VisionMcpHandlers, payload: Record<string, unknown>): Promise<{ status: number; body?: unknown }> {
  // JSON-RPC 通知（无 id）按规范回 202 空体
  if (payload.id === undefined || payload.id === null) {
    return { status: 202 };
  }
  const server = createVisionMcpServer(handlers);
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  const expectedId = payload.id;
  const response = await new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('MCP 处理超时')), 180_000);
    clientTransport.onmessage = (msg) => {
      if (msg && typeof msg === 'object' && (msg as { id?: unknown }).id === expectedId) {
        clearTimeout(timer);
        resolve(msg);
      }
    };
    server.connect(serverTransport).then(() => clientTransport.start()).then(() => {
      void clientTransport.send(payload as never);
    }).catch((e) => {
      clearTimeout(timer);
      reject(e);
    });
  }).finally(() => {
    void clientTransport.close().catch(() => undefined);
    void server.close().catch(() => undefined);
  });
  return { status: 200, body: response };
}

// 启动本地 HTTP MCP 服务（port 传 0 自动选择空闲端口）
export async function startVisionMcpHttpServer(handlers: VisionMcpHandlers, port = 0): Promise<VisionMcpHttpHandle> {
  const httpServer = http.createServer(async (req, res) => {
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    if (pathname !== '/mcp' && pathname !== '/') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found, use /mcp' }));
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed in stateless mode; send MCP requests via POST' },
        id: null,
      }));
      return;
    }
    try {
      const body = await readJsonBody(req);
      const items = Array.isArray(body) ? body : [body];
      const results: unknown[] = [];
      for (const item of items) {
        if (!item || typeof item !== 'object') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32600, message: 'Invalid Request' }, id: null }));
          return;
        }
        const r = await processRpcPayload(handlers, item as Record<string, unknown>);
        if (r.body !== undefined) results.push(r.body);
      }
      if (results.length === 0) {
        res.writeHead(202);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(Array.isArray(body) ? results : results[0]));
    } catch (e) {
      if (!res.headersSent) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          error: { code: -32700, message: e instanceof Error ? e.message : 'Bad Request' },
          id: null,
        }));
      } else {
        res.end();
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, '127.0.0.1', () => resolve());
  });
  const actualPort = (httpServer.address() as AddressInfo).port;

  return {
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}/mcp`,
    stop: () =>
      new Promise<void>((resolve) => {
        httpServer.closeAllConnections?.();
        httpServer.close(() => resolve());
        const timer = setTimeout(resolve, 3000);
        if (typeof timer === 'object' && timer && 'unref' in timer) timer.unref();
      }),
  };
}
