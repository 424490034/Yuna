/**
 * OMP Provider 凭据门控单测：无凭据必须 skipped，有凭据才 ready，绝不伪造成功
 */
import { evaluateOmpProviderCredential } from '../credentialGate';
import { getOmpProviderDefinition } from '../registry';
import type { OmpProviderDefinition } from '../types';

/** 读取定义（测试内缺失直接失败） */
function requireDefinition(id: string): OmpProviderDefinition {
  const definition = getOmpProviderDefinition(id);
  if (!definition) {
    throw new Error(`missing definition: ${id}`);
  }
  return definition;
}

describe('evaluateOmpProviderCredential', () => {
  it('无任何凭据时返回 skipped/missing_credentials，且不携带 secret', () => {
    const decision = evaluateOmpProviderCredential({
      definition: requireDefinition('devin'),
      env: {},
      now: 1_000,
    });
    expect(decision).toEqual({ status: 'skipped', reason: 'missing_credentials' });
    expect(decision.secret).toBeUndefined();
  });

  it('显式 API Key 通过门控并脱敏', () => {
    const decision = evaluateOmpProviderCredential({
      definition: requireDefinition('devin'),
      source: { apiKey: 'sk-devin-1234567890' },
      env: {},
    });
    expect(decision.status).toBe('ready');
    expect(decision.authMode).toBe('api_key');
    expect(decision.source).toBe('api_key');
    expect(decision.secret).toBe('sk-devin-1234567890');
    expect(decision.maskedCredential).toBe(`sk-d${'*'.repeat(11)}7890`);
  });

  it('环境变量 API Key 可用于 Modal', () => {
    const decision = evaluateOmpProviderCredential({
      definition: requireDefinition('modal'),
      env: { MODAL_PROXY_TOKEN: 'wk-modal-token-123' },
    });
    expect(decision.status).toBe('ready');
    expect(decision.maskedCredential).not.toBe('wk-modal-token-123');
  });

  it('有效 OAuth 令牌通过门控', () => {
    const decision = evaluateOmpProviderCredential({
      definition: requireDefinition('devin'),
      source: { oauth: { accessToken: 'oauth-token-abcdef', expiresAt: 2_000 } },
      env: {},
      now: 1_000,
    });
    expect(decision.status).toBe('ready');
    expect(decision.source).toBe('oauth');
    expect(decision.secret).toBe('oauth-token-abcdef');
  });

  it('过期 OAuth 令牌标记 skipped 并区分是否可刷新', () => {
    const expiredWithoutRefresh = evaluateOmpProviderCredential({
      definition: requireDefinition('devin'),
      source: { oauth: { accessToken: 'expired-token', expiresAt: 500 } },
      env: {},
      now: 1_000,
    });
    expect(expiredWithoutRefresh).toMatchObject({
      status: 'skipped',
      reason: 'oauth_token_expired',
      source: 'oauth',
    });

    const expiredWithRefresh = evaluateOmpProviderCredential({
      definition: requireDefinition('devin'),
      source: {
        oauth: {
          accessToken: 'expired-token',
          refreshToken: 'refresh-token',
          expiresAt: 500,
        },
      },
      env: {},
      now: 1_000,
    });
    expect(expiredWithRefresh).toMatchObject({
      status: 'skipped',
      reason: 'oauth_token_expired_requires_refresh',
    });
  });

  it('仅支持 API Key 的 Provider 不接受 OAuth 令牌冒充', () => {
    const decision = evaluateOmpProviderCredential({
      definition: requireDefinition('bifrost'),
      source: { oauth: { accessToken: 'oauth-token' } },
      env: {},
    });
    expect(decision).toEqual({ status: 'skipped', reason: 'missing_credentials' });
  });
});
