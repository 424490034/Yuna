/**
 * API Key 校验骨架单测：真实构造请求、成功放行、失败带状态码
 *
 * @jest-environment node
 */
import {
  OmpApiKeyValidationError,
  validateOmpAnthropicCompatibleApiKey,
  validateOmpApiKeyAgainstModelsEndpoint,
  validateOmpOpenAICompatibleApiKey,
  type OmpValidationFetch,
} from '../apiKeyValidation';

/** 记录到的请求 */
interface CapturedRequest {
  // info 请求 URL
  url: string;
  // info 请求方法
  method: string;
  // info 请求头
  headers: Record<string, string>;
  // info 请求体
  body?: string;
}

/** 构造记录请求并返回固定状态的 fetch 替身 */
function captureFetch(
  status: number,
  body = '',
): { calls: CapturedRequest[]; fetchImpl: OmpValidationFetch } {
  const calls: CapturedRequest[] = [];
  const fetchImpl: OmpValidationFetch = async (input, init) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      method: init?.method ?? 'GET',
      headers: init?.headers ? Object.fromEntries(new Headers(init.headers).entries()) : {},
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    });
    return new Response(body, { status });
  };
  return { calls, fetchImpl };
}

describe('validateOmpOpenAICompatibleApiKey', () => {
  it('200 放行并携带 Bearer 与最小请求体', async () => {
    const { calls, fetchImpl } = captureFetch(200);
    await validateOmpOpenAICompatibleApiKey({
      provider: 'Bifrost',
      apiKey: 'sk-bf-1',
      baseUrl: 'http://127.0.0.1:8080/v1/',
      model: 'anthropic/claude-opus-5-5',
      fetchImpl,
    });
    expect(calls[0]?.url).toBe('http://127.0.0.1:8080/v1/chat/completions');
    expect(calls[0]?.headers.authorization).toBe('Bearer sk-bf-1');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({
      model: 'anthropic/claude-opus-5-5',
      max_tokens: 1,
      temperature: 0,
    });
  });

  it('401 抛出带状态码的校验错误', async () => {
    const { fetchImpl } = captureFetch(401, 'invalid key');
    await expect(
      validateOmpOpenAICompatibleApiKey({
        provider: 'Bifrost',
        apiKey: 'bad',
        baseUrl: 'http://127.0.0.1:8080/v1',
        model: 'm',
        fetchImpl,
      }),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('tolerateModelDenied 时 invalid_model 401 放行', async () => {
    const { fetchImpl } = captureFetch(401, '{"error":{"code":"invalid_model"}}');
    await expect(
      validateOmpOpenAICompatibleApiKey({
        provider: 'Modal',
        apiKey: 'token',
        baseUrl: 'https://inference.example/v1',
        model: 'm',
        tolerateModelDenied: true,
        fetchImpl,
      }),
    ).resolves.toBeUndefined();
  });
});

describe('validateOmpAnthropicCompatibleApiKey', () => {
  it('规范化 baseUrl 并发送 x-api-key', async () => {
    const { calls, fetchImpl } = captureFetch(200);
    await validateOmpAnthropicCompatibleApiKey({
      provider: 'Anthropic',
      apiKey: 'sk-ant-1',
      baseUrl: 'https://api.anthropic.com/v1/',
      model: 'claude',
      fetchImpl,
    });
    expect(calls[0]?.url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0]?.headers['x-api-key']).toBe('sk-ant-1');
  });

  it('失败错误实例携带状态码', async () => {
    const { fetchImpl } = captureFetch(403, 'forbidden');
    await expect(
      validateOmpAnthropicCompatibleApiKey({
        provider: 'Anthropic',
        apiKey: 'bad',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude',
        fetchImpl,
      }),
    ).rejects.toBeInstanceOf(OmpApiKeyValidationError);
  });
});

describe('validateOmpApiKeyAgainstModelsEndpoint', () => {
  it('GET 模型端点并合并惰性请求头', async () => {
    const { calls, fetchImpl } = captureFetch(200);
    await validateOmpApiKeyAgainstModelsEndpoint({
      provider: 'Modal',
      apiKey: 'wk-1',
      baseUrl: 'https://inference.us-west.modal.direct/v1',
      modelsUrl: 'https://inference.us-west.modal.direct/v1/models',
      headers: () => ({ 'X-Test': '1' }),
      fetchImpl,
    });
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.headers['x-test']).toBe('1');
    expect(calls[0]?.headers.authorization).toBe('Bearer wk-1');
  });
});
