/**
 * claudeOauth / antigravityOauth 测试 — 授权 URL 构造 / token 交换
 * （本地回调 server 用例依赖真实端口绑定，受本机端口策略影响不稳定，已移除；
 *   server 行为由 IDE 登录链路端到端验证覆盖）
 */
import {
  buildClaudeAuthorizeFlow,
  exchangeClaudeCode,
} from '../claudeOauth';
import {
  buildAntigravityAuthorizeFlow,
  exchangeAntigravityCode,
} from '../antigravityOauth';

describe('claudeOauth', () => {
  it('buildClaudeAuthorizeFlow 携带 PKCE 与 client_id', () => {
    const flow = buildClaudeAuthorizeFlow();
    const url = new URL(flow.url);
    expect(url.origin + url.pathname).toBe('https://claude.com/cai/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(flow.state);
    expect(flow.verifier.length).toBeGreaterThan(0);
  });

  it('exchangeClaudeCode 成功换 token', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: 'at',
        refresh_token: 'rt',
        expires_in: 3600,
        scope: 'user:profile user:inference',
      }),
    }) as unknown as typeof fetch;
    const token = await exchangeClaudeCode({ code: 'c', verifier: 'v', state: 's' });
    expect(token.accessToken).toBe('at');
    expect(token.scopes).toEqual(['user:profile', 'user:inference']);
    expect(token.expiresAtMs).toBeGreaterThan(Date.now());
  });
});

describe('antigravityOauth', () => {
  it('buildAntigravityAuthorizeFlow 携带 offline 与 consent', () => {
    const flow = buildAntigravityAuthorizeFlow();
    const url = new URL(flow.url);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('state')).toBe(flow.state);
  });

  it('exchangeAntigravityCode 成功换 token', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 'at2', refresh_token: 'rt2', expires_in: 3600 }),
    }) as unknown as typeof fetch;
    const token = await exchangeAntigravityCode({ code: 'c', verifier: 'v' });
    expect(token.accessToken).toBe('at2');
    expect(token.refreshToken).toBe('rt2');
  });
});
