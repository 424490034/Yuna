/**
 * @jest-environment node
 */
// info 建连阶段传输重试反转语义测试：
// info fetch reject = 响应未受理，重放天然安全 → 一律有界重试（豁免中止），不再枚举错误形态；
// info 流式 body 不可重放时单次尝试；响应分类路径（4xx 不重试 / 429/5xx 退避重试）保持不变
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import type { FetchFunction } from '@ai-sdk/provider-utils';
import {
  buildModelHttpError,
  fetchWithTransportRetry,
  isOpencodeSessionMissingResponse,
  isTransportRetryExhaustedResponse,
  type NativeLanguageModelConfig,
} from '../nativeLanguageModel';

// info 构造指定状态的 Response 替身
const makeResponse = (status: number): Response => new Response('body', { status });

describe('fetchWithTransportRetry 建连阶段重试（反转语义）', () => {
  it('未知形态 reject（Failed to fetch）→ 退避重试后成功', async () => {
    const impl = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(makeResponse(200));
    const res = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as FetchFunction,
    );
    expect(res.ok).toBe(true);
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it('已知瞬态 reject（ECONNRESET）→ 仍重试（保持既有行为）', async () => {
    const impl = jest
      .fn()
      .mockRejectedValueOnce(new Error('read ECONNRESET'))
      .mockResolvedValueOnce(makeResponse(200));
    const res = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as FetchFunction,
    );
    expect(res.ok).toBe(true);
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it('未知形态 reject 持续失败 → 耗尽尝试后抛出最后一次原始错误', async () => {
    const previous = process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS;
    process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS = '3';
    try {
      const boom = new TypeError('Failed to fetch');
      const impl = jest.fn().mockRejectedValue(boom);
      await expect(
        fetchWithTransportRetry('Test', 'https://example.test/v1/chat', { body: '{"a":1}' }, impl as unknown as FetchFunction),
      ).rejects.toBe(boom);
      // info 显式覆盖为 3 次尝试
      expect(impl).toHaveBeenCalledTimes(3);
    } finally {
      if (previous === undefined) {
        delete process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS;
      } else {
        process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS = previous;
      }
    }
  });

  it('缺省尝试次数为 6（首次 + 5 次重试），尝试耗尽后抛出最后错误', async () => {
    jest.useFakeTimers();
    const previous = process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS;
    delete process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS;
    try {
      const boom = new TypeError('Failed to fetch');
      const impl = jest.fn().mockRejectedValue(boom);
      const pending = fetchWithTransportRetry(
        'Test',
        'https://example.test/v1/chat',
        { body: '{"a":1}' },
        impl as unknown as FetchFunction,
      );
      const assertion = expect(pending).rejects.toBe(boom);
      await jest.runAllTimersAsync();
      await assertion;
      expect(impl).toHaveBeenCalledTimes(6);
    } finally {
      if (previous === undefined) {
        delete process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS;
      } else {
        process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS = previous;
      }
      jest.useRealTimers();
    }
  });

  it('signal 已中止 → 立即抛出不重试', async () => {
    const ac = new AbortController();
    ac.abort();
    const boom = new TypeError('Failed to fetch');
    const impl = jest.fn().mockRejectedValue(boom);
    await expect(
      fetchWithTransportRetry(
        'Test',
        'https://example.test/v1/chat',
        { signal: ac.signal },
        impl as unknown as FetchFunction,
      ),
    ).rejects.toBe(boom);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('AbortError 形态 reject → 视为中止不重试', async () => {
    const abortErr = new DOMException('Aborted', 'AbortError');
    const impl = jest.fn().mockRejectedValue(abortErr);
    await expect(
      fetchWithTransportRetry('Test', 'https://example.test/v1/chat', {}, impl as unknown as FetchFunction),
    ).rejects.toBe(abortErr);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('响应头超时（普通 Error）→ 建连阶段退避重试后成功', async () => {
    jest.useFakeTimers();
    const previous = process.env.YUNA_LLM_CONNECT_TIMEOUT_MS;
    process.env.YUNA_LLM_CONNECT_TIMEOUT_MS = '20';
    try {
      // info 挂起 fetch 收到响应头超时信号后 reject，模拟网关零字节静默
      const hangingFetch = (
        _url: string | URL | globalThis.Request,
        init?: RequestInit,
      ): Promise<Response> =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) return;
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      const impl = jest
        .fn()
        .mockImplementationOnce(hangingFetch as unknown as FetchFunction)
        .mockResolvedValueOnce(makeResponse(200));
      const pending = fetchWithTransportRetry(
        'Test',
        'https://example.test/v1/chat',
        { body: '{"a":1}' },
        impl as unknown as FetchFunction,
      );
      // info 20ms 响应头超时 + 首次退避 500ms（含抖动上限 550ms）
      await jest.advanceTimersByTimeAsync(20);
      await jest.advanceTimersByTimeAsync(2_000);
      const res = await pending;
      expect(res.ok).toBe(true);
      expect(impl).toHaveBeenCalledTimes(2);
    } finally {
      if (previous === undefined) {
        delete process.env.YUNA_LLM_CONNECT_TIMEOUT_MS;
      } else {
        process.env.YUNA_LLM_CONNECT_TIMEOUT_MS = previous;
      }
      jest.useRealTimers();
    }
  });

  it('流式 body（ReadableStream）不可重放 → 单次尝试不重试', async () => {
    const boom = new TypeError('Failed to fetch');
    const impl = jest.fn().mockRejectedValue(boom);
    const stream = new ReadableStream<Uint8Array>();
    await expect(
      fetchWithTransportRetry(
        'Test',
        'https://example.test/v1/chat',
        { body: stream as unknown as RequestInit['body'] },
        impl as unknown as FetchFunction,
      ),
    ).rejects.toBe(boom);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('400 响应 → 不重试直接返回响应（分类路径保持）', async () => {
    const impl = jest.fn().mockResolvedValue(makeResponse(400));
    const res = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as FetchFunction,
    );
    expect(res.status).toBe(400);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('429 响应 → 退避重试后成功（分类路径保持）', async () => {
    const impl = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429))
      .mockResolvedValueOnce(makeResponse(200));
    const res = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as FetchFunction,
    );
    expect(res.ok).toBe(true);
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it('URL 重试期间每次以同一 url+init 重放（body 可重发形态）', async () => {
    const impl = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(makeResponse(200));
    const init: RequestInit = { method: 'POST', body: '{"a":1}' };
    await fetchWithTransportRetry('Test', 'https://example.test/v1/chat', init, impl as unknown as FetchFunction);
    expect(impl).toHaveBeenCalledTimes(2);
    // info 两次调用以同一 url 字符串重放（fetchFn 收到的是 headers 超时包装展开后的 init）
    expect(impl.mock.calls[0]?.[0]).toBe('https://example.test/v1/chat');
    expect(impl.mock.calls[1]?.[0]).toBe('https://example.test/v1/chat');
    expect((impl.mock.calls[1]?.[1] as RequestInit | undefined)?.method).toBe('POST');
    expect((impl.mock.calls[1]?.[1] as RequestInit | undefined)?.body).toBeDefined();
  });

  it('最后一次可重试响应耗尽 → 打标并在 buildModelHttpError detail 写入 token', async () => {
    const previous = process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS;
    process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS = '2';
    try {
      const impl = jest.fn().mockResolvedValue(makeResponse(503));
      const response = await fetchWithTransportRetry(
        'Test',
        'https://example.test/v1/chat',
        { body: '{"a":1}' },
        impl as unknown as FetchFunction,
      );
      expect(impl).toHaveBeenCalledTimes(2);
      expect(isTransportRetryExhaustedResponse(response)).toBe(true);
      const config: NativeLanguageModelConfig = {
        modelId: 'test-model',
        apiKey: 'k',
        baseUrl: 'https://example.test',
        provider: 'anthropic',
      };
      const error = buildModelHttpError('Test', config, 'doStream', response, 'overloaded');
      expect(error.detail).toContain('transport_retry_exhausted');
      expect(error.retryable).toBe(true);
    } finally {
      if (previous === undefined) {
        delete process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS;
      } else {
        process.env.YUNA_LLM_TRANSPORT_MAX_ATTEMPTS = previous;
      }
    }
  });

  it('非重试 400 单次返回不打耗尽标记', async () => {
    const impl = jest.fn().mockResolvedValue(makeResponse(400));
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as FetchFunction,
    );
    expect(impl).toHaveBeenCalledTimes(1);
    expect(isTransportRetryExhaustedResponse(response)).toBe(false);
  });
});

describe('fetchWithTransportRetry onProviderRetry 观察者', () => {
  it('429 重试前回调 attempt/status/backoff，成功轮不回调', async () => {
    const impl = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429))
      .mockResolvedValueOnce(makeResponse(200));
    const onProviderRetry = jest.fn();
    const res = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as FetchFunction,
      { onProviderRetry },
    );
    expect(res.ok).toBe(true);
    expect(onProviderRetry).toHaveBeenCalledTimes(1);
    const retry = onProviderRetry.mock.calls[0]?.[0] as {
      attempt: number;
      maxAttempts?: number;
      status?: number;
      delayMs: number;
    };
    expect(retry.attempt).toBe(1);
    expect(retry.maxAttempts).toBe(6);
    expect(retry.status).toBe(429);
    expect(retry.delayMs).toBeGreaterThan(0);
  });

  it('观察者抛错不影响重试', async () => {
    const impl = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(makeResponse(200));
    const onProviderRetry = jest.fn(() => {
      throw new Error('observer boom');
    });
    const res = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as FetchFunction,
      { onProviderRetry },
    );
    expect(res.ok).toBe(true);
    expect(impl).toHaveBeenCalledTimes(2);
  });
});

/** 构造缺会话头 400 响应（opencode 系网关 MissingSessionID 口径） */
const makeMissingSessionResponse = (): Response =>
  new Response(
    JSON.stringify({
      error: {
        message: 'Request is missing x-opencode-session and cannot be routed efficiently.',
        type: 'MissingSessionID',
      },
    }),
    { status: 400, headers: { 'content-type': 'application/json' } },
  );

/** 读取请求头（兼容 Headers 实例与普通记录） */
const readHeader = (init: RequestInit | undefined, name: string): string | undefined => {
  const headers = init?.headers;
  if (!headers) return undefined;
  const lower = name.toLowerCase();
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  if (Array.isArray(headers)) {
    const hit = headers.find((pair) => pair[0].toLowerCase() === lower);
    return hit?.[1];
  }
  const record = headers as Record<string, string>;
  const key = Object.keys(record).find((k) => k.toLowerCase() === lower);
  return key ? record[key] : undefined;
};

describe('fetchWithTransportRetry 缺 x-opencode-session 自动补齐', () => {
  it('判定函数仅识别 400 且声明缺会话头的响应体', () => {
    const body = '{"error":{"message":"Request is missing x-opencode-session","type":"MissingSessionID"}}';
    expect(isOpencodeSessionMissingResponse(400, body)).toBe(true);
    expect(isOpencodeSessionMissingResponse(400, '{"type":"MissingSessionID"}')).toBe(true);
    expect(isOpencodeSessionMissingResponse(401, body)).toBe(false);
    expect(isOpencodeSessionMissingResponse(400, '{"error":{"message":"bad request"}}')).toBe(false);
    expect(isOpencodeSessionMissingResponse(400, '')).toBe(false);
  });

  it('400 MissingSessionID → 自动注入 x-opencode-session 并原样重放成功', async () => {
    const url = 'https://example.test/v1/chat-missing-session-a';
    const impl = jest
      .fn()
      .mockResolvedValueOnce(makeMissingSessionResponse())
      .mockResolvedValueOnce(makeResponse(200));
    const res = await fetchWithTransportRetry(
      'Test',
      url,
      { method: 'POST', body: '{"a":1}', headers: { Authorization: 'Bearer k' } },
      impl as unknown as FetchFunction,
    );
    expect(res.status).toBe(200);
    expect(impl).toHaveBeenCalledTimes(2);
    expect(readHeader(impl.mock.calls[0]?.[1] as RequestInit, 'x-opencode-session')).toBeUndefined();
    const injected = readHeader(impl.mock.calls[1]?.[1] as RequestInit, 'x-opencode-session');
    expect(injected).toMatch(/^ses_/);
    expect(readHeader(impl.mock.calls[1]?.[1] as RequestInit, 'Authorization')).toBe('Bearer k');
    // info 同一线程/会话种子两次得到同一会话 id（上游路由稳定）
    const retryWithSeed = jest
      .fn()
      .mockResolvedValueOnce(makeMissingSessionResponse())
      .mockResolvedValueOnce(makeResponse(200));
    await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat-missing-session-b',
      { method: 'POST', body: '{"a":1}' },
      retryWithSeed as unknown as FetchFunction,
      undefined,
      { opencodeSessionSeed: 'thread-stable-1' },
    );
    const retryWithSeed2 = jest
      .fn()
      .mockResolvedValueOnce(makeMissingSessionResponse())
      .mockResolvedValueOnce(makeResponse(200));
    await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat-missing-session-c',
      { method: 'POST', body: '{"a":1}' },
      retryWithSeed2 as unknown as FetchFunction,
      undefined,
      { opencodeSessionSeed: 'thread-stable-1' },
    );
    expect(readHeader(retryWithSeed.mock.calls[1]?.[1] as RequestInit, 'x-opencode-session')).toBe(
      readHeader(retryWithSeed2.mock.calls[1]?.[1] as RequestInit, 'x-opencode-session'),
    );
  });

  it('端点确认要求会话头后，后续请求发送前预注入（不再先吃 400）', async () => {
    const url = 'https://example.test/v1/chat-missing-session-remember';
    const impl = jest
      .fn()
      .mockResolvedValueOnce(makeMissingSessionResponse())
      .mockResolvedValueOnce(makeResponse(200))
      .mockResolvedValueOnce(makeResponse(200));
    const init = { method: 'POST', body: '{"a":1}', headers: { 'Content-Type': 'application/json' } };
    await fetchWithTransportRetry('Test', url, init, impl as unknown as FetchFunction);
    const nextInit = { method: 'POST', body: '{"a":1}', headers: { 'Content-Type': 'application/json' } };
    const res = await fetchWithTransportRetry('Test', url, nextInit, impl as unknown as FetchFunction);
    expect(res.status).toBe(200);
    expect(impl).toHaveBeenCalledTimes(3);
    expect(readHeader(impl.mock.calls[1]?.[1] as RequestInit, 'x-opencode-session')).toMatch(/^ses_/);
    expect(readHeader(impl.mock.calls[2]?.[1] as RequestInit, 'x-opencode-session')).toMatch(/^ses_/);
  });

  it('非缺会话头的 400 保持不重试', async () => {
    const url = 'https://example.test/v1/chat-bad-request';
    const impl = jest.fn().mockResolvedValueOnce(makeResponse(400));
    const res = await fetchWithTransportRetry(
      'Test',
      url,
      { method: 'POST', body: '{"a":1}' },
      impl as unknown as FetchFunction,
    );
    expect(res.status).toBe(400);
    expect(impl).toHaveBeenCalledTimes(1);
  });
});
