/**
 * @jest-environment node
 */
// info 网关耗尽上游凭证（502 upstream_credentials_exhausted）：传输层只发一次、
// info 错误标记不可重试、鉴权轮转不误判为账户失败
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
import { clearAuthRotationState, withAuthKeyRotation } from '../authRotationFetch';
import { clearAccessTokenRefreshHandlers } from '../providerTokenRefreshHook';
import { GATEWAY_CREDENTIALS_EXHAUSTED_CODE } from '../gatewayExhaustionCore';

/** 耗尽凭证错误响应体 */
const EXHAUSTED_BODY = JSON.stringify({
  error: { code: GATEWAY_CREDENTIALS_EXHAUSTED_CODE, message: 'all upstream keys exhausted' },
});

/** 构造响应替身 */
function makeResponse(status: number, body = EXHAUSTED_BODY): Response {
  return new Response(body, { status });
}

/** 构造仅需 provider 的最小模型配置 */
function makeConfig(): NativeLanguageModelConfig {
  return { provider: 'mistral', modelId: 'mistral-medium-latest' } as unknown as NativeLanguageModelConfig;
}

describe('网关耗尽凭证传输层快速失败', () => {
  it('502 耗尽凭证响应不进入传输重试（仅一次请求）', async () => {
    const impl = jest.fn().mockResolvedValue(makeResponse(502));
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as typeof fetch,
    );
    expect(response.status).toBe(502);
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it('普通 502 仍按既有策略退避重试（回归）', async () => {
    const impl = jest
      .fn()
      .mockResolvedValueOnce(makeResponse(502, 'Bad Gateway'))
      .mockResolvedValueOnce(makeResponse(200, '{}'));
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { body: '{"a":1}' },
      impl as unknown as typeof fetch,
    );
    expect(response.status).toBe(200);
    expect(impl).toHaveBeenCalledTimes(2);
  });

  it('HTTP 错误构造标记不可重试且保留错误信封', () => {
    const error = buildModelHttpError(
      'NativeModel',
      makeConfig(),
      'doStream',
      makeResponse(502),
      EXHAUSTED_BODY,
    );
    expect(error.retryable).toBe(false);
    expect(error.statusCode).toBe(502);
    expect(error.detail).toContain(GATEWAY_CREDENTIALS_EXHAUSTED_CODE);
  });

  it('鉴权轮转不把网关耗尽当作账户失败（不切换 Key）', async () => {
    clearAuthRotationState();
    clearAccessTokenRefreshHandlers();
    const calls: Request[] = [];
    const baseFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = input instanceof Request ? input : new Request(input, init);
      calls.push(request.clone());
      return makeResponse(502);
    }) as typeof fetch;
    const rotatingFetch = withAuthKeyRotation('mistral', ['k1', 'k2'], baseFetch);
    const response = await fetchWithTransportRetry(
      'Test',
      'https://example.test/v1/chat',
      { method: 'POST', headers: { Authorization: 'Bearer k1' }, body: '{}' },
      rotatingFetch as unknown as typeof fetch,
    );
    expect(response.status).toBe(502);
    expect(calls).toHaveLength(1);
  });
});
