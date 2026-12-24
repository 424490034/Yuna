/**
 * LocalLlmHttpClient 定向测试。
 *
 * 使用真实 127.0.0.1 HTTP 服务验证信封解析、鉴权头、错误映射、超时、取消与 SSE 透传。
 *
 * @jest-environment node
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { LocalLlmHttpClient } from '../LocalLlmHttpClient';

jest.setTimeout(20000);

// 测试令牌
const token = 'http-client-secret-token-1234567890';

// 需要关闭的测试服务
const servers: Server[] = [];

// 启动回环测试服务
function startServer(
  handler: (request: IncomingMessage, response: ServerResponse, body: string) => void,
): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        handler(request, response, Buffer.concat(chunks).toString('utf8'));
      });
    });
    servers.push(server);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address !== null ? address.port : 0);
    });
  });
}

// 关闭全部测试服务并断开连接
async function closeServers(): Promise<void> {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

afterEach(async () => {
  await closeServers();
});

describe('LocalLlmHttpClient 信封与错误', () => {
  it('健康检查发送 Bearer 鉴权头并解析成功信封', async () => {
    let seenAuthorization = '';
    const port = await startServer((request, response) => {
      seenAuthorization = request.headers.authorization ?? '';
      const body = JSON.stringify({
        ok: true,
        value: {
          protocolVersion: 1,
          moduleVersion: '1.0.0',
          ready: true,
          capabilitiesSummary: { backends: ['cpu'], features: ['streaming'], modelCount: 0 },
        },
      });
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(body);
    });
    const client = new LocalLlmHttpClient({ port, token });
    expect(client.baseUrl).toBe(`http://127.0.0.1:${port}`);
    const result = await client.health();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.ready).toBe(true);
      expect(result.value.protocolVersion).toBe(1);
    }
    expect(seenAuthorization).toBe(`Bearer ${token}`);
  });

  it('401 错误信封原样透出 fault，且故障详情不含令牌', async () => {
    const port = await startServer((_request, response) => {
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: false, fault: { code: 'engine_auth_failed', detail: null } }));
    });
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.capabilities();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('engine_auth_failed');
      expect(JSON.stringify(result)).not.toContain(token);
    }
  });

  it('非 2xx 且无合法信封时归类为 engine_request_failed 并携带状态码', async () => {
    const port = await startServer((_request, response) => {
      response.writeHead(500, { 'content-type': 'text/plain' });
      response.end('boom');
    });
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.models();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('engine_request_failed');
      expect(result.fault.detail).toEqual({ status: 500 });
    }
  });

  it('成功状态但载荷不合法时返回 engine_protocol_error', async () => {
    const port = await startServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: true, value: { broken: true } }));
    });
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.health();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('engine_protocol_error');
    }
  });

  it('超时返回 engine_timeout，外部 AbortSignal 返回 engine_unavailable', async () => {
    const port = await startServer(() => undefined);
    const client = new LocalLlmHttpClient({ port, token, defaultTimeoutMs: 200 });
    const timedOut = await client.health({ timeoutMs: 120 });
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.fault.code).toBe('engine_timeout');
    }
    const controller = new AbortController();
    const pending = client.health({ signal: controller.signal, timeoutMs: 5000 });
    setTimeout(() => controller.abort(), 50);
    const aborted = await pending;
    expect(aborted.ok).toBe(false);
    if (!aborted.ok) {
      expect(aborted.fault.code).toBe('engine_unavailable');
      expect(aborted.fault.detail).toEqual({ reason: 'aborted' });
    }
  });

  it('连接被拒绝时返回 engine_request_failed', async () => {
    const port = await startServer((_request, response) => response.end());
    await closeServers();
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.health({ timeoutMs: 1000 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('engine_request_failed');
    }
  });

  it('扫描、加载与卸载请求会校验请求体并解析对应响应', async () => {
    const seenPaths: string[] = [];
    const port = await startServer((request, response, body) => {
      seenPaths.push(`${request.method ?? ''} ${request.url ?? ''}`);
      if (request.url === '/v1/models/scan') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            ok: true,
            value: { protocolVersion: 1, scannedAt: new Date().toISOString(), models: [] },
          }),
        );
        return;
      }
      if (request.url === '/v1/instances/load') {
        response.writeHead(200, { 'content-type': 'application/json' });
        const parsed = JSON.parse(body) as { modelId: string; preset: object };
        response.end(
          JSON.stringify({
            ok: true,
            value: {
              instance: {
                id: 'inst-1',
                modelId: parsed.modelId,
                state: 'ready',
                backend: 'cpu',
                preset: parsed.preset,
                activeRequests: 0,
                queuedRequests: 0,
                progress: null,
                loadedAt: new Date().toISOString(),
                lastUsedAt: null,
                fault: null,
              },
            },
          }),
        );
        return;
      }
      if (request.url === '/v1/instances/inst-1/unload') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ ok: true, value: { instanceId: 'inst-1', state: 'unloaded' } }));
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: false, fault: { code: 'engine_request_failed', detail: null } }));
    });
    const client = new LocalLlmHttpClient({ port, token });
    const scanned = await client.scan({ request: { force: true } });
    expect(scanned.ok).toBe(true);
    const loaded = await client.load({ modelId: 'fake-model', preset: {} });
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.value.instance.modelId).toBe('fake-model');
    }
    const unloaded = await client.unload({ instanceId: 'inst-1' });
    expect(unloaded.ok).toBe(true);
    if (unloaded.ok) {
      expect(unloaded.value.state).toBe('unloaded');
    }
    expect(seenPaths).toEqual([
      'POST /v1/models/scan',
      'POST /v1/instances/load',
      'POST /v1/instances/inst-1/unload',
    ]);

    const invalid = await client.load({
      modelId: '',
      preset: {},
    } as unknown as Parameters<LocalLlmHttpClient['load']>[0]);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.fault.code).toBe('engine_request_invalid');
    }
  });
});

describe('LocalLlmHttpClient 流式对话', () => {
  it('SSE 字节原样透传并支持取消底层连接', async () => {
    const seen: { body?: Record<string, unknown> } = {};
    let connectionClosedResolve: (() => void) | null = null;
    const connectionClosed = new Promise<void>((resolve) => {
      connectionClosedResolve = resolve;
    });
    const port = await startServer((request, response, body) => {
      seen.body = JSON.parse(body) as Record<string, unknown>;
      response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      response.write('data: {"choices":[{"delta":{"content":"he"}}]}\n\n');
      response.write('data: {"choices":[{"delta":{"content":"llo"}}]}\n\n');
      response.on('close', () => connectionClosedResolve?.());
    });
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.chatCompletionsStream({
      model: 'fake-model',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(seen.body?.stream).toBe(true);
    const reader = result.value.stream.getReader();
    const decoder = new TextDecoder();
    let text = '';
    // 读取直到两帧都到达后取消，不等待服务端结束
    while (!text.includes('"content":"llo"')) {
      const chunk = await reader.read();
      expect(chunk.done).toBe(false);
      if (chunk.done) {
        break;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    expect(text).toContain('"content":"he"');
    expect(text).toContain('"content":"llo"');
    expect(text).toContain('data: ');
    await result.value.cancel('client cancelled');
    await connectionClosed;
    await reader.cancel().catch(() => undefined);
  });

  it('流式请求收到错误信封时转为统一 fault', async () => {
    const port = await startServer((_request, response) => {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({ ok: false, fault: { code: 'model_not_found', detail: null } }),
      );
    });
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.chatCompletionsStream({
      model: 'missing',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('model_not_found');
    }
  });

  it('流式请求收到 200 JSON 错误信封时转为统一 fault', async () => {
    const port = await startServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({ ok: false, fault: { code: 'chat_failed', detail: null } }),
      );
    });
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.chatCompletionsStream({
      model: 'fake-model',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fault.code).toBe('chat_failed');
    }
  });

  it('非流式对话解析 completion 信封', async () => {
    const seen: { body?: Record<string, unknown> } = {};
    const port = await startServer((request, response, body) => {
      seen.body = JSON.parse(body) as Record<string, unknown>;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          ok: true,
          value: {
            id: 'chatcmpl-1',
            object: 'chat.completion',
            created: 1,
            model: 'fake-model',
            choices: [
              { index: 0, message: { role: 'assistant', content: 'hello' }, finish_reason: 'stop' },
            ],
          },
        }),
      );
    });
    const client = new LocalLlmHttpClient({ port, token });
    const result = await client.chatCompletions({
      model: 'fake-model',
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.choices[0]?.message.content).toBe('hello');
    }
    expect(seen.body?.stream).toBeUndefined();
  });
});
