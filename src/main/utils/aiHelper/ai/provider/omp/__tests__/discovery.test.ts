/**
 * OMP Provider 模型发现单测：
 * - 无凭据/专用协议必须 skipped；
 * - OpenAI 兼容端点走真实 listModels 请求并合并目录；
 * - 网络失败返回 failed，不伪造模型列表。
 *
 * @jest-environment node
 */
import { evaluateOmpProviderCredential } from '../credentialGate';
import { discoverOmpProviderModels, type OmpDiscoveryFetch } from '../discovery';
import { getOmpProviderDefinition } from '../registry';
import type { OmpProviderDefinition } from '../types';

/** 记录到的请求 */
interface CapturedRequest {
  // info 请求 URL
  url: string;
  // info 请求方法
  method: string;
  // info 请求头
  headers: Record<string, string>;
}

/** 读取定义（测试内缺失直接失败） */
function requireDefinition(id: string): OmpProviderDefinition {
  const definition = getOmpProviderDefinition(id);
  if (!definition) {
    throw new Error(`missing definition: ${id}`);
  }
  return definition;
}

/** 构造返回固定 JSON 的 fetch 替身（真实 Response，不使用 jest.mock） */
function jsonFetch(
  body: unknown,
  status = 200,
): { calls: CapturedRequest[]; fetchImpl: OmpDiscoveryFetch } {
  const calls: CapturedRequest[] = [];
  const fetchImpl: OmpDiscoveryFetch = async (input, init) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      method: init?.method ?? 'GET',
      headers: init?.headers ? Object.fromEntries(new Headers(init.headers).entries()) : {},
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { calls, fetchImpl };
}

describe('discoverOmpProviderModels', () => {
  it('凭据门控为 skipped 时直接跳过，不发起请求', async () => {
    const { calls, fetchImpl } = jsonFetch({ data: [] });
    const result = await discoverOmpProviderModels({
      definition: requireDefinition('modal'),
      credential: evaluateOmpProviderCredential({
        definition: requireDefinition('modal'),
        env: {},
      }),
      fetchImpl,
    });
    expect(result).toEqual({
      status: 'skipped',
      models: [],
      reason: 'missing_credentials',
    });
    expect(calls).toHaveLength(0);
  });

  it('Kiro 专用协议在通用发现下明确 skipped', async () => {
    const definition = requireDefinition('kiro');
    const result = await discoverOmpProviderModels({
      definition,
      credential: evaluateOmpProviderCredential({
        definition,
        source: { apiKey: 'ksk_test_key' },
        env: {},
      }),
      env: { KIRO_API_REGION: 'us-east-1' },
      fetchImpl: jsonFetch({ data: [] }).fetchImpl,
    });
    expect(result).toEqual({
      status: 'skipped',
      models: [],
      reason: 'provider_specific_discovery_requires_real_account',
    });
  });

  it('OpenAI 兼容端点真实拉取模型并合并目录（含 pricing/usage）', async () => {
    const definition = requireDefinition('modal');
    const { calls, fetchImpl } = jsonFetch({
      data: [
        {
          id: 'modal-model-a',
          name: 'Modal A',
          context_length: 200_000,
          pricing: { input_per_million: 1.5, output_per_million: 6 },
        },
      ],
    });
    const result = await discoverOmpProviderModels({
      definition,
      credential: evaluateOmpProviderCredential({
        definition,
        source: { apiKey: 'modal-token-123' },
        env: {},
      }),
      baseUrl: 'https://inference.example.modal.direct/v1',
      now: 900,
      fetchImpl,
    });

    expect(result.status).toBe('ok');
    expect(result.baseUrl).toBe('https://inference.example.modal.direct/v1');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      'https://inference.example.modal.direct/v1/models',
    );
    expect(calls[0]?.headers.authorization).toBe('Bearer modal-token-123');
    expect(result.models).toHaveLength(1);
    expect(result.catalog?.updatedAt).toBe(900);
    expect(result.catalog?.models[0]).toMatchObject({
      id: 'modal-model-a',
      name: 'Modal A',
      metadata: {
        contextWindow: 200_000,
        pricing: { inputPerMillion: 1.5, outputPerMillion: 6 },
      },
      lastSeenAt: 900,
      missCount: 0,
    });
  });

  it('上游 HTTP 失败返回 failed 并保留错误信息', async () => {
    const definition = requireDefinition('bifrost');
    const result = await discoverOmpProviderModels({
      definition,
      credential: evaluateOmpProviderCredential({
        definition,
        source: { apiKey: 'sk-bf-test' },
        env: {},
      }),
      baseUrl: 'http://127.0.0.1:8080/v1',
      fetchImpl: jsonFetch({ error: 'boom' }, 500).fetchImpl,
    });
    expect(result.status).toBe('failed');
    expect(result.models).toEqual([]);
    expect(result.error).toContain('500');
  });
});
