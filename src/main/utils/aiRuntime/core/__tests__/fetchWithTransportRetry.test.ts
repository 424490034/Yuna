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
import { fetchWithTransportRetry } from '../nativeLanguageModel';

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
    const boom = new TypeError('Failed to fetch');
    const impl = jest.fn().mockRejectedValue(boom);
    await expect(
      fetchWithTransportRetry('Test', 'https://example.test/v1/chat', { body: '{"a":1}' }, impl as unknown as FetchFunction),
    ).rejects.toBe(boom);
    // info 缺省 YUNA_LLM_TRANSPORT_MAX_ATTEMPTS=3
    expect(impl).toHaveBeenCalledTimes(3);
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
});
