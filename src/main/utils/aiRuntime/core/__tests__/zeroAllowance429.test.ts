/**
 * @jest-environment node
 */
// info 429 零额度（x-ratelimit-limit*: 0）快速失败、账户轮换与普通 429 回归
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import type { NativeLanguageModelConfig } from '../nativeLanguageModel';
import { buildModelHttpError, fetchWithTransportRetry } from '../nativeLanguageModel';
import {
  clearAuthRotationState,
  withAuthKeyRotation,
} from '../authRotationFetch';
import { clearAccessTokenRefreshHandlers } from '../providerTokenRefreshHook';
import {
  decideTransportRetry,
  formatZeroAllowanceNotice,
  isBillingCapUsageLimit,
  isUsageLimitOutcome,
  parseRateLimitReason,
} from '../llmErrorClassifyCore';
import { describeStreamError } from '../streamErrorHandler';
import { parseSseStream } from '../nativeSseParser';

/** 零额度 429 响应头（请求分钟级限额为 0） */
const ZERO_ALLOWANCE_HEADERS: Record<string, string> = {
  'x-ratelimit-limit-req-minute': '0',
  'x-ratelimit-remaining-req-minute': '0',
};

/** 构造带状态码与响应头的错误对象 */
function errWithHeaders(status: number, message: string, headers: Record<string, string>): Error {
  const error = new Error(message);
  const carrier = error as unknown as Record<string, unknown>;
  carrier.status = status;
  carrier.headers = new Headers(headers);
  return error;
}

/** 构造指定状态与响应头的响应替身 */
function makeResponse(status: number, headers?: Record<string, string>, body = 'Rate limit exceeded'): Response {
  return new Response(body, { status, headers });
}

/** 构造仅需 provider 的最小模型配置 */
function makeConfig(): NativeLanguageModelConfig {
  return { provider: 'mistral', modelId: 'mistral-medium-latest' } as unknown as NativeLanguageModelConfig;
}

describe('429 零额度分类', () => {
  it('零额度通知文案命中额度耗尽与账单上限', () => {
    const notice = formatZeroAllowanceNotice('x-ratelimit-limit-req-minute');
    expect(notice).toContain('x-ratelimit-limit-req-minute: 0');
    expect(parseRateLimitReason(notice)).toBe('QUOTA_EXHAUSTED');
    expect(isUsageLimitOutcome(429, notice)).toBe(true);
    expect(isBillingCapUsageLimit(429, notice)).toBe(true);
  });

  it('响应头零额度直接判定为不可重试额度墙', () => {
    const error = errWithHeaders(429, 'Rate limit exceeded', ZERO_ALLOWANCE_HEADERS);
    expect(decideTransportRetry(error, 0)).toMatchObject({
      retryable: false,
      reason: 'QUOTA_EXHAUSTED',
    });
  });

  it('普通 429（非零限额）仍可重试（回归）', () => {
    const error = errWithHeaders(429, 'Rate limit exceeded', { 'x-ratelimit-limit-req-minute': '60' });
    const decision = decideTransportRetry(error, 0);
    expect(decision.retryable).toBe(true);
    expect(decision.reason).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('流错误分类把零额度头识别为不可重试账单上限', () => {
    const error = errWithHeaders(429, 'Rate limit exceeded', ZERO_ALLOWANCE_HEADERS);
    const desc = describeStreamError(error);
    expect(desc.retryable).toBe(false);
    expect(desc.message).toContain('充值');
  });
});

describe('传输层零额度快速失败', () => {
  it('429 零额度响应不进入传输重试（仅一次请求）', async () => {
    const impl = jest.fn().mockResolvedValue(makeResponse(429, ZERO_ALLOWANCE_HEADERS));
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as typeof fetch,
    );
    expect(response.status).toBe(429);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('普通 429 仍按既有策略退避重试（回归）', async () => {
    const impl = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(429, { 'x-ratelimit-limit-req-minute': '60' }))
      .mockResolvedValueOnce(makeResponse(200));
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as typeof fetch,
    );
    expect(response.status).toBe(200);
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it('HTTP 错误构造携带零额度通知且不可重试', () => {
    const response = makeResponse(429, ZERO_ALLOWANCE_HEADERS);
    const error = buildModelHttpError('NativeModel', makeConfig(), 'doStream', response, 'Rate limit exceeded');
    expect(error.retryable).toBe(false);
    expect(error.statusCode).toBe(429);
    expect(error.message).toContain('x-ratelimit-limit-req-minute: 0');
  });

  it('SSE 非 2xx 错误消息保留零额度头（持久化后可再分类）', async () => {
    const response = makeResponse(429, ZERO_ALLOWANCE_HEADERS, JSON.stringify({ error: { message: 'Rate limit exceeded' } }));
    const parts: Array<{ type: string; error?: Error }> = [];
    for await (const part of parseSseStream(response)) {
      parts.push(part as unknown as { type: string; error?: Error });
    }
    const errorPart = parts.find((part) => part.type === 'error');
    expect(errorPart?.error?.message).toContain('x-ratelimit-limit-req-minute: 0');
  });
});

describe('零额度 429 账户轮换', () => {
  beforeEach(() => {
    clearAuthRotationState();
    clearAccessTokenRefreshHandlers();
  });

  it('有兄弟账户时按既有策略轮换并成功', async () => {
    const calls: Request[] = [];
    const baseFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = input instanceof Request ? input : new Request(input, init);
      calls.push(request.clone());
      return calls.length === 1 ? makeResponse(429, ZERO_ALLOWANCE_HEADERS) : makeResponse(200);
    }) as typeof fetch;
    const rotatingFetch = withAuthKeyRotation('mistral', ['k1', 'k2'], baseFetch);
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { method: 'POST', headers: { Authorization: 'Bearer k1' }, body: '{}' },
      rotatingFetch as unknown as typeof fetch,
    );
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.headers.get('authorization')).toBe('Bearer k2');
  });

  it('无兄弟账户时直接失败（不进入传输重试）', async () => {
    const calls: Request[] = [];
    const baseFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = input instanceof Request ? input : new Request(input, init);
      calls.push(request.clone());
      return makeResponse(429, ZERO_ALLOWANCE_HEADERS);
    }) as typeof fetch;
    const rotatingFetch = withAuthKeyRotation('mistral', ['k1'], baseFetch);
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { method: 'POST', headers: { Authorization: 'Bearer k1' }, body: '{}' },
      rotatingFetch as unknown as typeof fetch,
    );
    expect(response.status).toBe(429);
    expect(calls).toHaveLength(1);
  });
});
