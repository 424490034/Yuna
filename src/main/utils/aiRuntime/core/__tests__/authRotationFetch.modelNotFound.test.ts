/**
 * Anthropic 模型级 404 轮换集成单测（鉴权池 fetch 层）
 *
 * @jest-environment node
 */

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  clearAuthRotationState,
  withAuthKeyRotation,
} from '../authRotationFetch';
import { clearAccessTokenRefreshHandlers } from '../providerTokenRefreshHook';

/** 构造按序返回自定义状态与响应体的假 fetch */
function makeResponseFetch(responses: Array<{ status: number; body?: string }>): {
  fetchImpl: typeof fetch;
  calls: Request[];
} {
  const queue = [...responses];
  const calls: Request[] = [];
  const impl = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init);
    calls.push(request.clone());
    const next = queue.shift() ?? { status: 200, body: 'ok' };
    return new Response(next.body ?? '', { status: next.status });
  };
  return { fetchImpl: impl as typeof fetch, calls };
}

/** 构造 Anthropic 模型不存在错误信封 */
function anthropicModelNotFoundBody(modelId: string): string {
  return JSON.stringify({
    type: 'error',
    error: { type: 'not_found_error', message: `model: ${modelId}` },
  });
}

/** 构造携带模型的 Anthropic 请求初始化 */
function makeInit(input: { key: string; model: string }): {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
} {
  return {
    method: 'POST',
    headers: { 'x-api-key': input.key, 'content-type': 'application/json' },
    body: JSON.stringify({ model: input.model, messages: [] }),
  };
}

describe('authRotationFetch 模型级 404', () => {
  const ROTATION_URL = 'https://api.test/v1/messages';

  beforeEach(() => {
    clearAuthRotationState();
    clearAccessTokenRefreshHandlers();
  });

  it('模型不存在时轮转到下一个 Key 并保持请求体不变', async () => {
    const { fetchImpl, calls } = makeResponseFetch([
      { status: 404, body: anthropicModelNotFoundBody('claude-x') },
      { status: 200, body: 'ok' },
    ]);
    const fetchWithRotation = withAuthKeyRotation('anthropic', ['a1', 'a2'], fetchImpl);
    const response = await fetchWithRotation(ROTATION_URL, makeInit({ key: 'a1', model: 'claude-x' }));
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.headers.get('x-api-key')).toBe('a2');
    expect(await calls[1]?.text()).toBe(JSON.stringify({ model: 'claude-x', messages: [] }));
  });

  it('404 信封模型与请求模型不一致时不轮转', async () => {
    const { fetchImpl, calls } = makeResponseFetch([
      { status: 404, body: anthropicModelNotFoundBody('claude-other') },
    ]);
    const fetchWithRotation = withAuthKeyRotation('anthropic', ['a1', 'a2'], fetchImpl);
    const response = await fetchWithRotation(ROTATION_URL, makeInit({ key: 'a1', model: 'claude-x' }));
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(1);
  });

  it('非 Anthropic provider 的 404 不轮转', async () => {
    const { fetchImpl, calls } = makeResponseFetch([
      { status: 404, body: anthropicModelNotFoundBody('claude-x') },
    ]);
    const fetchWithRotation = withAuthKeyRotation('openai', ['a1', 'a2'], fetchImpl);
    const response = await fetchWithRotation(ROTATION_URL, makeInit({ key: 'a1', model: 'claude-x' }));
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(1);
  });

  it('全部 Key 均缺该模型时返回最后一次 404', async () => {
    const body = anthropicModelNotFoundBody('claude-x');
    const { fetchImpl, calls } = makeResponseFetch([
      { status: 404, body },
      { status: 404, body },
    ]);
    const fetchWithRotation = withAuthKeyRotation('anthropic', ['a1', 'a2'], fetchImpl);
    const response = await fetchWithRotation(ROTATION_URL, makeInit({ key: 'a1', model: 'claude-x' }));
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.headers.get('x-api-key')).toBe('a2');
  });

  it('模型级 404 轮转成功后，下一请求粘在新 Key', async () => {
    const modelBody = anthropicModelNotFoundBody('claude-x');
    const { fetchImpl, calls } = makeResponseFetch([
      { status: 404, body: modelBody },
      { status: 200, body: 'ok' },
      { status: 200, body: 'ok' },
    ]);
    const fetchWithRotation = withAuthKeyRotation('anthropic', ['a1', 'a2'], fetchImpl);
    const init = makeInit({ key: 'a1', model: 'claude-x' });
    await fetchWithRotation(ROTATION_URL, init);
    await fetchWithRotation(ROTATION_URL, init);
    expect(calls).toHaveLength(3);
    expect(calls[2]?.headers.get('x-api-key')).toBe('a2');
  });
});
