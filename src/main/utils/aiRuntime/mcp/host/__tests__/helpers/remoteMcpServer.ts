// info 真实远程 MCP 夹具：本地 HTTP server 实现 modern / legacy Streamable HTTP / 旧版 SSE
// info 不使用 mock；测试通过 WiFi 之外的本地回环地址发起真实 HTTP 请求

import http from 'node:http';
import type { AddressInfo } from 'node:net';

// info 夹具模式
export type RemoteServerMode = 'modern' | 'legacy-http' | 'legacy-sse';

// info 启动参数
export interface RemoteServerOptions {
  mode: RemoteServerMode;
  // info 非空时要求 Authorization: Bearer <token>
  token?: string;
}

// info 调用统计
export interface RemoteServerStats {
  initialize: number;
  discover: number;
  list: number;
  call: number;
  requests: number;
  authFailures: number;
  streams: number;
}

// info 夹具句柄
export interface RemoteMcpServer {
  url: string;
  stats: RemoteServerStats;
  // info 下一次指定方法返回指定 HTTP 状态
  failNext(method: string, status: number): void;
  // info 下一次响应返回非法 JSON
  malformedNext(): void;
  // info 主动断开全部 SSE 流
  dropStreams(): void;
  close(): Promise<void>;
}

// info 暴露的工具
const TOOLS = [
  { name: 'echo', description: '回显文本', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } },
  { name: 'stats', description: '返回调用统计', inputSchema: { type: 'object', properties: {} } },
  { name: 'notify', description: '发送列表变更', inputSchema: { type: 'object', properties: {} } },
  { name: 'unavailable', description: '强制失败', inputSchema: { type: 'object', properties: {} } },
];

// info 工具文本结果
function textResult(text: string): Record<string, unknown> {
  return { content: [{ type: 'text', text }] };
}

// info 读取 JSON 请求体
async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

// info 启动真实远程夹具
export async function startRemoteMcpServer(options: RemoteServerOptions): Promise<RemoteMcpServer> {
  const stats: RemoteServerStats = {
    initialize: 0,
    discover: 0,
    list: 0,
    call: 0,
    requests: 0,
    authFailures: 0,
    streams: 0,
  };
  const failures = new Map<string, number>();
  const streams = new Set<http.ServerResponse>();
  let malformed = false;
  const sessionId = 'fixture-session';

  const server = http.createServer((req, res) => {
    void handle(req, res);
  });

  // info 校验授权头
  function authorized(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    if (!options.token) return true;
    if (req.headers.authorization === `Bearer ${options.token}`) return true;
    stats.authFailures += 1;
    res.writeHead(401, { 'WWW-Authenticate': 'Bearer realm="fixture"' });
    res.end('unauthorized');
    return false;
  }

  // info 发送 JSON 响应
  function sendJson(res: http.ServerResponse, value: unknown, session = false): void {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session) headers['Mcp-Session-Id'] = sessionId;
    res.writeHead(200, headers);
    res.end(JSON.stringify(value));
  }

  // info 发送 JSON-RPC 结果
  function sendResult(res: http.ServerResponse, id: unknown, result: unknown, session = false): void {
    sendJson(res, { jsonrpc: '2.0', id, result }, session);
  }

  // info 发送 JSON-RPC 错误
  function sendError(res: http.ServerResponse, id: unknown, code: number, message: string): void {
    sendJson(res, { jsonrpc: '2.0', id, error: { code, message } });
  }

  // info 开始一条 SSE 流
  function openStream(res: http.ServerResponse): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    streams.add(res);
    stats.streams += 1;
    res.on('close', () => streams.delete(res));
  }

  // info 写一条 SSE 事件
  function writeEvent(res: http.ServerResponse, value: unknown, event?: string): void {
    if (event) res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(value)}\n\n`);
  }

  // info 强制状态失败
  function forcedFailure(res: http.ServerResponse, method: string): boolean {
    const status = failures.get(method);
    if (status === undefined) return false;
    failures.delete(method);
    res.writeHead(status, { 'Content-Type': 'text/plain' });
    res.end(`forced ${status}`);
    return true;
  }

  // info 强制非法 JSON
  function forcedMalformed(res: http.ServerResponse): boolean {
    if (!malformed) return false;
    malformed = false;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{not-json');
    return true;
  }

  // info 处理工具调用
  function callTool(name: string): unknown {
    if (name === 'echo') return textResult('echo-ok');
    if (name === 'stats') return textResult(JSON.stringify({ ...stats }));
    if (name === 'notify') {
      for (const stream of streams) {
        writeEvent(stream, {
          jsonrpc: '2.0',
          method: 'notifications/tools/list_changed',
          params: {},
        });
      }
      return textResult('notified');
    }
    return textResult('unavailable');
  }

  // info 现代方法结果
  function modernResult(method: string, params: Record<string, unknown>): Record<string, unknown> | undefined {
    if (method === 'server/discover') {
      stats.discover += 1;
      return {
        resultType: 'complete',
        supportedVersions: ['2026-07-28'],
        capabilities: {
          tools: { listChanged: true },
          prompts: { listChanged: true },
          resources: { listChanged: true },
        },
        instructions: 'remote fixture',
        ttlMs: 60000,
        cacheScope: 'public',
      };
    }
    if (method === 'tools/list') {
      stats.list += 1;
      return { resultType: 'complete', ttlMs: 60000, cacheScope: 'public', tools: TOOLS };
    }
    if (method === 'tools/call') {
      stats.call += 1;
      return callTool(String(params.name)) as Record<string, unknown>;
    }
    if (method === 'resources/list') {
      return { resultType: 'complete', ttlMs: 60000, cacheScope: 'public', resources: [] };
    }
    if (method === 'prompts/list') {
      return { resultType: 'complete', ttlMs: 60000, cacheScope: 'public', prompts: [] };
    }
    if (method === 'ping') return {};
    return undefined;
  }

  // info 旧版 initialize 结果
  function legacyInitialize(): Record<string, unknown> {
    stats.initialize += 1;
    return {
      protocolVersion: '2025-11-25',
      capabilities: {
        tools: { listChanged: true },
        prompts: { listChanged: true },
        resources: { listChanged: true },
      },
      serverInfo: { name: 'remote-legacy-fixture', version: '1.0.0' },
    };
  }

  // info 旧版方法结果
  function legacyResult(method: string, params: Record<string, unknown>): Record<string, unknown> | undefined {
    if (method === 'initialize') return legacyInitialize();
    if (method === 'server/discover') return undefined;
    if (method === 'tools/list') {
      stats.list += 1;
      return { tools: TOOLS };
    }
    if (method === 'tools/call') {
      stats.call += 1;
      return callTool(String(params.name)) as Record<string, unknown>;
    }
    if (method === 'resources/list') return { resources: [] };
    if (method === 'prompts/list') return { prompts: [] };
    if (method === 'ping') return {};
    return undefined;
  }

  // info 处理旧版 SSE 的响应（经 GET 流回传）
  function sendSseResult(id: unknown, result: unknown): void {
    for (const stream of streams) writeEvent(stream, { jsonrpc: '2.0', id, result });
  }

  // info 请求入口
  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (options.mode === 'legacy-sse' && req.method === 'GET' && pathname === '/sse') {
      if (!authorized(req, res)) return;
      openStream(res);
      writeEvent(res, '/messages?session=1', 'endpoint');
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405);
      res.end();
      return;
    }
    if (!authorized(req, res)) return;
    const message = await readJson(req);
    if (!message || typeof message.method !== 'string') {
      res.writeHead(400);
      res.end();
      return;
    }
    stats.requests += 1;
    const method = message.method;
    const id = message.id;
    if (id === undefined) {
      res.writeHead(202);
      res.end();
      return;
    }
    if (forcedFailure(res, method)) return;
    if (forcedMalformed(res)) return;

    if (options.mode === 'modern' && method === 'subscriptions/listen') {
      openStream(res);
      writeEvent(res, {
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: { toolsListChanged: true, promptsListChanged: true, resourcesListChanged: true },
          _meta: { 'io.modelcontextprotocol/subscriptionId': id },
        },
      });
      return;
    }

    const params = message.params;
    const shaped = params !== null && typeof params === 'object' ? (params as Record<string, unknown>) : {};
    if (options.mode === 'modern') {
      const result = modernResult(method, shaped);
      if (!result) {
        sendError(res, id, -32601, `unknown method: ${method}`);
        return;
      }
      sendResult(res, id, result);
      return;
    }

    const result = legacyResult(method, shaped);
    if (!result) {
      if (options.mode === 'legacy-sse') {
        res.writeHead(202);
        res.end();
        return;
      }
      sendError(res, id, -32601, `unknown method: ${method}`);
      return;
    }
    if (options.mode === 'legacy-sse') {
      sendSseResult(id, result);
      res.writeHead(202);
      res.end();
      return;
    }
    sendResult(res, id, result, method === 'initialize');
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${address.port}`;

  return {
    url: options.mode === 'legacy-sse' ? `${base}/sse` : `${base}/mcp`,
    stats,
    failNext(method, status) {
      failures.set(method, status);
    },
    malformedNext() {
      malformed = true;
    },
    dropStreams() {
      for (const stream of streams) stream.end();
      streams.clear();
    },
    async close() {
      for (const stream of streams) stream.end();
      streams.clear();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
