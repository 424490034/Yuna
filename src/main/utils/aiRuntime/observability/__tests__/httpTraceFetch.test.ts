/**
 * @jest-environment node
 */
// info httpTraceFetch 单元测试
// info 同步自 cherry-studio src/main/ai/observability/__tests__/httpTraceFetch.test.ts
// info 适配差异：
// info   - vitest API → jest API (vi.fn → jest.fn, vi.waitFor → 异步轮询)
// info   - import 路径适配 yuan-platform
// info   - mock logger 模块（logger.ts 加载 electron-log 有副作用）

// info mock logger — 避免加载真实 logger.ts（依赖 electron/electron-log/electron-is）
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import type { Span, Tracer } from '@opentelemetry/api';
import { SpanStatusCode } from '@opentelemetry/api';

import { createHttpTraceFetch } from '../httpTraceFetch';

// info 等待 span 结束 — jest 无 vi.waitFor，用异步轮询替代
async function waitForEnded(
  state: { ended: boolean },
  timeoutMs = 1000,
): Promise<void> {
  const start = Date.now();
  while (!state.ended && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 10));
  }
  if (!state.ended) {
    throw new Error('span 未在超时内结束');
  }
}

// info 构造 fake tracer — 记录 span 的 attributes/status/end
function fakeTracer() {
  const attributes: Record<string, unknown> = {};
  const state = {
    ended: false,
    status: undefined as { code: SpanStatusCode; message?: string } | undefined,
  };
  const span = {
    setAttribute: (key: string, value: unknown) => {
      attributes[key] = value;
    },
    setStatus: (status: { code: SpanStatusCode; message?: string }) => {
      state.status = status;
    },
    recordException: jest.fn(),
    end: () => {
      state.ended = true;
    },
  } as unknown as Span;
  const tracer = { startSpan: () => span } as unknown as Tracer;
  return { tracer, attributes, state };
}

describe('createHttpTraceFetch', () => {
  // info AC-01: 记录 url/method/status + 脱敏 headers 为独立 attribute，body 仅作为 inputs/outputs
  it('记录 url/method/status + 脱敏 headers 为独立 attribute', async () => {
    const { tracer, attributes, state } = fakeTracer();
    const innerFetch = jest.fn(
      async () =>
        new Response('{"choices":[{"text":"hi"}]}', {
          status: 200,
          statusText: 'OK',
          headers: {
            'content-type': 'application/json',
            'set-cookie': 'session=secret',
          },
        }),
    );

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      modelName: 'gpt-x',
      tracer,
    });
    const res = await f('https://api.example.com/v1/chat', {
      method: 'POST',
      headers: {
        authorization: 'Bearer sk-secret',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-x',
        messages: [{ role: 'user', content: 'hello' }],
      }),
    });

    // info SDK 的 body 副本是完整未截断的流 — tee 不能破坏它
    expect(await res.text()).toBe('{"choices":[{"text":"hi"}]}');
    await waitForEnded(state);

    expect(attributes['trace.topicId']).toBe('t1');
    expect(attributes['trace.modelName']).toBe('gpt-x');
    expect(attributes.tags).toBe('HTTP');
    expect(attributes['http.method']).toBe('POST');
    expect(attributes['http.url']).toBe('https://api.example.com/v1/chat');
    expect(attributes['http.status']).toBe(200);
    expect(attributes['http.statusText']).toBe('OK');

    // info headers 在自己的 attribute 上（独立 tab），已脱敏
    const requestHeaders = JSON.parse(
      attributes['http.request.headers'] as string,
    );
    expect(requestHeaders.authorization).toBe('***');
    expect(requestHeaders['content-type']).toBe('application/json');
    const responseHeaders = JSON.parse(
      attributes['http.response.headers'] as string,
    );
    expect(responseHeaders['set-cookie']).toBe('***');

    // info inputs/outputs 仅携带 body — 无 url/method/headers 包裹
    expect(JSON.parse(attributes.inputs as string)).toEqual({
      model: 'gpt-x',
      messages: [{ role: 'user', content: 'hello' }],
    });
    expect(attributes.outputs).toBe('{"choices":[{"text":"hi"}]}');
  });

  // info AC-02: 请求 body 超过 maxBodyBytes 时截断
  it('请求 body 超过 maxBodyBytes 时截断', async () => {
    const { tracer, attributes, state } = fakeTracer();
    const innerFetch = jest.fn(async () => new Response(null, { status: 204 }));
    const big = 'x'.repeat(100);

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
      maxBodyBytes: 10,
    });
    await f('https://api.example.com', { method: 'POST', body: big });
    await waitForEnded(state);

    expect(attributes.inputs).toBe('xxxxxxxxxx…[truncated 90 chars]');
  });

  // info AC-03: 响应 body 超过 maxBodyBytes 时截断，但 SDK 副本保持完整
  it('响应 body 超过 maxBodyBytes 时截断，SDK 副本保持完整', async () => {
    const { tracer, attributes, state } = fakeTracer();
    const big = 'y'.repeat(100);
    const innerFetch = jest.fn(async () => new Response(big, { status: 200 }));

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
      maxBodyBytes: 10,
    });
    const res = await f('https://api.example.com', {});

    expect(await res.text()).toBe(big);
    await waitForEnded(state);
    expect(attributes.outputs).toBe('yyyyyyyyyy…[truncated 90 chars]');
  });

  // info AC-04: inner fetch reject 时 span 标记为 ERROR
  it('inner fetch reject 时 span 标记为 ERROR', async () => {
    const { tracer, state } = fakeTracer();
    const innerFetch = jest.fn(async () => {
      throw new Error('network down');
    });

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
    });
    await expect(f('https://api.example.com', {})).rejects.toThrow(
      'network down',
    );
    expect(state.ended).toBe(true);
    expect(state.status?.code).toBe(SpanStatusCode.ERROR);
    expect(state.status?.message).toBe('network down');
  });

  // info AC-05: 无 body 响应（GET/HEAD/204）立即结束 span
  it('无 body 响应立即结束 span', async () => {
    const { tracer, attributes, state } = fakeTracer();
    const innerFetch = jest.fn(
      async () => new Response(null, { status: 204, statusText: 'No Content' }),
    );

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
    });
    await f('https://api.example.com', { method: 'GET' });

    expect(state.ended).toBe(true);
    expect(attributes['http.status']).toBe(204);
    expect(attributes['http.statusText']).toBe('No Content');
    expect(attributes.outputs).toBeUndefined();
  });

  // info AC-06: 不管 headers init 形式，Authorization 都被脱敏
  it.each([
    [
      'plain object, capitalized key',
      {
        Authorization: 'Bearer sk-secret',
        'Content-Type': 'application/json',
      },
    ],
    ['Headers instance', new Headers({ Authorization: 'Bearer sk-secret' })],
    [
      'tuple-array init',
      [['Authorization', 'Bearer sk-secret']] as [string, string][],
    ],
  ])(
    'Authorization 脱敏不区分 init 形式 (%s)',
    async (_label, headers) => {
      const { tracer, attributes, state } = fakeTracer();
      const innerFetch = jest.fn(async () => new Response(null, { status: 204 }));

      const f = createHttpTraceFetch(innerFetch as never, {
        topicId: 't1',
        tracer,
      });
      await f('https://api.example.com', {
        method: 'POST',
        headers: headers as HeadersInit,
        body: '{}',
      });
      await waitForEnded(state);

      const requestHeaders = JSON.parse(
        attributes['http.request.headers'] as string,
      );
      const authKey = Object.keys(requestHeaders).find(
        (k) => k.toLowerCase() === 'authorization',
      )!;
      expect(requestHeaders[authKey]).toBe('***');
    },
  );

  // info AC-07: URL query 中的敏感参数被脱敏
  it('URL query 中的敏感参数被脱敏', async () => {
    const { tracer, attributes, state } = fakeTracer();
    const innerFetch = jest.fn(async () => new Response(null, { status: 204 }));

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
    });
    await f(
      'https://generativelanguage.googleapis.com/v1/models/gemini:generateContent?key=AIzaSECRET&alt=sse',
      { method: 'POST', body: '{}' },
    );
    await waitForEnded(state);

    const url = attributes['http.url'] as string;
    expect(url).not.toContain('AIzaSECRET');
    const parsed = new URL(url);
    expect(parsed.searchParams.get('key')).toBe('***');
    expect(parsed.searchParams.get('alt')).toBe('sse');
  });

  // info AC-08: URL userinfo（user:pass@host）被剥离
  it('URL userinfo 被剥离', async () => {
    const { tracer, attributes, state } = fakeTracer();
    const innerFetch = jest.fn(async () => new Response(null, { status: 204 }));

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
    });
    await f('https://user:s3cret@proxy.internal/v1/chat?key=AIzaSECRET', {
      method: 'POST',
      body: '{}',
    });
    await waitForEnded(state);

    const url = attributes['http.url'] as string;
    expect(url).not.toContain('s3cret');
    expect(url).not.toContain('AIzaSECRET');
    const parsed = new URL(url);
    expect(parsed.username).toBe('');
    expect(parsed.password).toBe('');
    expect(parsed.searchParams.get('key')).toBe('***');
  });

  // info AC-09: 请求 span 设置失败时回退到 untraced fetch
  it('请求 span 设置失败时回退到 untraced fetch', async () => {
    const innerFetch = jest.fn(async () => new Response('inner', { status: 200 }));
    const ended = jest.fn();
    // info setAttribute 抛错驱动 setup try/catch → passthrough
    const span = {
      setAttribute: () => {
        throw new Error('attr boom');
      },
      setStatus: () => {},
      recordException: jest.fn(),
      end: ended,
    } as unknown as Span;
    const tracer = { startSpan: () => span } as unknown as Tracer;

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
    });
    const res = await f('https://api.example.com/v1', {
      method: 'POST',
      body: '{}',
    });

    expect(await res.text()).toBe('inner');
    expect(innerFetch).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalled();
  });

  // info AC-10: tee 失败时返回原始 response
  it('tee 失败时返回原始 response', async () => {
    const { tracer, attributes, state } = fakeTracer();
    const real = new Response('real-body', { status: 200 });
    // info 自定义 body 无可用 tee() — 保持 body truthy 但 tee() 抛错
    Object.defineProperty(real, 'body', {
      get: () => ({
        tee: () => {
          throw new Error('no tee');
        },
      }),
    });
    const innerFetch = jest.fn(async () => real);

    const f = createHttpTraceFetch(innerFetch as never, {
      topicId: 't1',
      tracer,
    });
    const res = await f('https://api.example.com/v1', {
      method: 'POST',
      body: '{}',
    });

    expect(res).toBe(real);
    expect(attributes['http.trace.captureError']).toContain('no tee');
    expect(state.ended).toBe(true);
  });
});
