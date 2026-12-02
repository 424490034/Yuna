// info providerCompatRegistry OAuth 刷新失败 block 映射测试
import {
  OAUTH_ORG_POLICY_BLOCK_MS,
  OAUTH_REFRESH_FAILURE_BLOCK_MS,
  resolveOAuthRefreshBlock,
  resolveProviderErrorFlags,
} from '../providerCompatRegistry';

describe('resolveProviderErrorFlags', () => {
  it('dead-grant/revoked 映射 AuthFailed + OAuthExpiry', () => {
    expect(resolveProviderErrorFlags({ deadGrant: true })).toEqual([
      'AuthFailed',
      'OAuthExpiry',
    ]);
    expect(resolveProviderErrorFlags({ revoked: true })).toContain('AuthFailed');
  });

  it('402/429/额度文案映射 UsageLimit', () => {
    expect(resolveProviderErrorFlags({ status: 402 })).toContain('UsageLimit');
    expect(resolveProviderErrorFlags({ message: 'quota exceeded' })).toContain('UsageLimit');
  });

  it('组织拒绝映射 AccountPolicy', () => {
    expect(resolveProviderErrorFlags({ orgPolicy: true })).toContain('AccountPolicy');
  });

  it('网络/5xx/超时映射 Transient', () => {
    expect(resolveProviderErrorFlags({ status: 503 })).toEqual(['Transient']);
    expect(resolveProviderErrorFlags({ message: 'fetch failed' })).toEqual(['Transient']);
  });
});

describe('resolveOAuthRefreshBlock', () => {
  it('dead-grant 禁用凭据', () => {
    const decision = resolveOAuthRefreshBlock({ status: 400, deadGrant: true });
    expect(decision).toMatchObject({
      scope: 'auth',
      disableCredential: true,
      authRecovery: false,
    });
  });

  it('org 拒绝 7 天隔离', () => {
    const decision = resolveOAuthRefreshBlock({ status: 403, orgPolicy: true });
    expect(decision).toMatchObject({
      scope: 'oauth-org-policy',
      blockMs: OAUTH_ORG_POLICY_BLOCK_MS,
      disableCredential: false,
    });
  });

  it('revoked 进入 auth-recovery 并清 access', () => {
    const decision = resolveOAuthRefreshBlock({ status: 403, revoked: true });
    expect(decision).toMatchObject({
      scope: 'auth',
      authRecovery: true,
      dropAccessToken: true,
      disableCredential: false,
    });
  });

  it('瞬时失败 5 分钟退避、保留凭据', () => {
    const decision = resolveOAuthRefreshBlock({ message: 'ECONNRESET' });
    expect(decision).toMatchObject({
      scope: 'oauth-refresh-failure',
      blockMs: OAUTH_REFRESH_FAILURE_BLOCK_MS,
      disableCredential: false,
      dropAccessToken: false,
    });
  });

  it('invalid_scope 去 scope 重试失败后退避（400 不判死）', () => {
    const decision = resolveOAuthRefreshBlock({
      status: 400,
      code: 'invalid_scope',
      message: 'invalid_scope',
    });
    expect(decision.scope).toBe('oauth-refresh-failure');
    expect(decision.disableCredential).toBe(false);
  });

  it('402 账单墙映射账户策略隔离', () => {
    const decision = resolveOAuthRefreshBlock({ status: 402 });
    expect(decision.scope).toBe('usage-limit');
    expect(decision.disableCredential).toBe(false);
  });

  it('不可分类失败不阻断', () => {
    expect(resolveOAuthRefreshBlock({ status: 401, code: 'invalid_client' }).scope).toBe('none');
  });
});
