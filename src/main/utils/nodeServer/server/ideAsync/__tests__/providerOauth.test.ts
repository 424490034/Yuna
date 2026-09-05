/**
 * claudeOauth / antigravityOauth 测试 — 授权 URL 构造 / 本地回调 / token 交换
 */
import http from 'node:http';
import {
  CLAUDE_OAUTH_PATH,
  CLAUDE_OAUTH_PORT,
  buildClaudeAuthorizeFlow,
  exchangeClaudeCode,
  startClaudeLocalServer,
} from '../claudeOauth';
import {
  ANTIGRAVITY_OAUTH_PATH,
  ANTIGRAVITY_OAUTH_PORT,
  buildAntigravityAuthorizeFlow,
  exchangeAntigravityCode,
  startAntigravityLocalServer,
} from '../antigravityOauth';

/** 本地 GET 便捷封装（agent:false 防 keep-alive 阻塞 worker 退出） */
function httpGet(url: string): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, { agent: false }, (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0 });
      })
      .on('error', reject);
  });
}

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

  it('startClaudeLocalServer 收匹配 state 的 code', async () => {
    const server = await startClaudeLocalServer('st1');
    expect(server).not.toBeNull();
    const wait = server!.waitForCode(5000);
    await httpGet(`http://localhost:${CLAUDE_OAUTH_PORT}${CLAUDE_OAUTH_PATH}?state=st1&code=c1`);
    expect((await wait)?.code).toBe('c1');
    server!.close();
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

  it('startAntigravityLocalServer 收匹配 state 的 code', async () => {
    const server = await startAntigravityLocalServer('st2');
    expect(server).not.toBeNull();
    const wait = server!.waitForCode(5000);
    await httpGet(
      `http://localhost:${ANTIGRAVITY_OAUTH_PORT}${ANTIGRAVITY_OAUTH_PATH}?state=st2&code=c2`,
    );
    expect((await wait)?.code).toBe('c2');
    server!.close();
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
