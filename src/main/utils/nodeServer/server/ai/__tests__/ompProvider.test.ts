/**
 * OMP Provider RPC 测试：账户列表 / 登录入口跳过 / 模型发现成功与跳过。
 *
 * @jest-environment node
 */
import {
  handleOmpProviderRequest,
  type OmpProviderDiscoverResult,
  type OmpProviderListResult,
  type OmpProviderLoginResult,
} from '../ompProvider';
import type { OmpDiscoveryFetch } from '../../../../aiHelper/ai/provider/omp/discovery';

/** 构造返回固定 JSON 的 fetch 替身（真实 Response） */
function jsonFetch(body: unknown, status = 200): OmpDiscoveryFetch {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
}

describe('handleOmpProviderRequest - list', () => {
  it('返回四个 Provider 的账户与凭据状态', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'list' },
      { env: {}, now: 1000 },
    )) as OmpProviderListResult;
    expect(result.success).toBe(true);
    expect(result.providers?.map((view) => view.id)).toEqual([
      'kiro',
      'devin',
      'modal',
      'bifrost',
    ]);
    expect(result.providers?.every((view) => view.credential.status === 'skipped')).toBe(
      true,
    );
  });
});

describe('handleOmpProviderRequest - discover', () => {
  it('无凭据时返回 skipped 且不发起请求', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'discover', providerId: 'modal' },
      { env: {}, now: 1000 },
    )) as OmpProviderDiscoverResult;
    expect(result).toMatchObject({
      success: false,
      status: 'skipped',
      reason: 'missing_credentials',
    });
    expect(result.message).toContain('缺少凭据');
  });

  it('专用协议在通用发现下明确 skipped', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'discover', providerId: 'kiro', apiKey: 'ksk_test_key' },
      { env: {}, now: 1000 },
    )) as OmpProviderDiscoverResult;
    expect(result.status).toBe('skipped');
    expect(result.reason).toBe(
      'provider_specific_discovery_requires_real_account',
    );
  });

  it('OpenAI 兼容端点发现成功返回模型列表', async () => {
    const result = (await handleOmpProviderRequest(
      {
        action: 'discover',
        providerId: 'modal',
        apiKey: 'modal-token-123',
        baseUrl: 'https://inference.example.modal.direct/v1',
      },
      {
        env: {},
        now: 2000,
        fetchImpl: jsonFetch({ data: [{ id: 'modal-model-a', name: 'Modal A' }] }),
      },
    )) as OmpProviderDiscoverResult;
    expect(result.success).toBe(true);
    expect(result.status).toBe('ok');
    expect(result.models).toEqual([{ id: 'modal-model-a', name: 'Modal A' }]);
  });

  it('发现结果携带 reasoning 梯度而非丢弃', async () => {
    const result = (await handleOmpProviderRequest(
      {
        action: 'discover',
        providerId: 'modal',
        apiKey: 'modal-token-123',
        baseUrl: 'https://inference.example.modal.direct/v1',
      },
      {
        env: {},
        now: 2000,
        fetchImpl: jsonFetch({
          data: [
            {
              id: 'modal-reasoning',
              name: 'Modal Reasoning',
              reasoning: { supported_efforts: ['low', 'high'], default_effort: 'high' },
            },
          ],
        }),
      },
    )) as OmpProviderDiscoverResult;
    expect(result.success).toBe(true);
    expect(result.models?.[0]).toMatchObject({
      id: 'modal-reasoning',
      reasoningLadder: {
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        source: 'object',
      },
    });
  });

  it('上游失败返回 failed 与错误信息', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'discover', providerId: 'bifrost', apiKey: 'sk-bf' },
      { env: {}, now: 2000, fetchImpl: jsonFetch({ error: 'boom' }, 500) },
    )) as OmpProviderDiscoverResult;
    expect(result.status).toBe('failed');
    expect(result.error).toContain('500');
  });
});

describe('handleOmpProviderRequest - login', () => {
  it('OAuth Provider 无真实应用凭据时明确 skipped', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'devin' },
      { env: {}, now: 1000 },
    )) as OmpProviderLoginResult;
    expect(result).toMatchObject({
      success: true,
      skipped: true,
      reason: 'oauth_not_configured',
    });
    expect(result.message).toContain('OAuth');
  });

  it('已配置凭据时返回 alreadyConfigured', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'kiro' },
      { env: { KIRO_API_KEY: 'ksk_abcdefghijk' }, now: 1000 },
    )) as OmpProviderLoginResult;
    expect(result).toMatchObject({ success: true, alreadyConfigured: true });
  });

  it('仅支持 API Key 的 Provider 登录返回 api_key_required', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'modal' },
      { env: {}, now: 1000 },
    )) as OmpProviderLoginResult;
    expect(result.reason).toBe('api_key_required');
  });

  it('未知 Provider 返回 unknown_provider', async () => {
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'not-exist' },
      { env: {}, now: 1000 },
    )) as OmpProviderLoginResult;
    expect(result.reason).toBe('unknown_provider');
  });
});
