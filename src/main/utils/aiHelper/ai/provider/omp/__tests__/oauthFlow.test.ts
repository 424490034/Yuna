/**
 * OAuth 骨架单测：PKCE / 授权 URL / token 交换 / device code 轮询
 *
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import {
  OmpDeviceCodeError,
  pollOmpDeviceCodeFlow,
  type OmpDeviceCodePollResult,
} from '../deviceCode';
import {
  buildOmpOAuthAuthorizeUrl,
  exchangeOmpOAuthCode,
  type OmpFetch,
} from '../oauthFlow';
import { createOmpOAuthState, generateOmpPkce } from '../oauthPkce';

/** 构造确定性时钟（sleep 推进 now） */
function fakeClock(start = 0): {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  sleeps: number[];
} {
  let current = start;
  const sleeps: number[] = [];
  return {
    now: () => current,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      current += ms;
    },
    sleeps,
  };
}

describe('OAuth PKCE / 授权 URL', () => {
  it('生成的 S256 challenge 与 verifier 摘要一致', async () => {
    const pkce = await generateOmpPkce();
    expect(pkce.verifier).toMatch(/^[A-Za-z0-9_-]{100,}$/);
    const expected = createHash('sha256')
      .update(pkce.verifier)
      .digest('base64url');
    expect(pkce.challenge).toBe(expected);
  });

  it('授权 URL 携带 PKCE / state / scope 与额外参数', () => {
    const url = new URL(
      buildOmpOAuthAuthorizeUrl({
        authorizeUrl: 'https://app.devin.ai/auth/cli/continue',
        clientId: 'cli-client',
        redirectUri: 'http://127.0.0.1:59653/callback',
        state: 'state-1',
        codeChallenge: 'challenge-1',
        scopes: ['read', 'write'],
        extraParams: { prompt: 'select_account' },
      }),
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('cli-client');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(url.searchParams.get('scope')).toBe('read write');
    expect(url.searchParams.get('prompt')).toBe('select_account');
  });

  it('OAuth state 为随机 UUID 且非空', () => {
    const first = createOmpOAuthState();
    const second = createOmpOAuthState();
    expect(first).toMatch(/^[0-9a-f-]{36}$/i);
    expect(second).not.toBe(first);
  });
});

describe('exchangeOmpOAuthCode', () => {
  it('真实 POST 交换 token 并解析过期时间', async () => {
    let capturedBody: Record<string, unknown> = {};
    const fetchImpl: OmpFetch = async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          access_token: 'access-1',
          refresh_token: 'refresh-1',
          expires_in: 3600,
          token_type: 'Bearer',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };
    const before = Date.now();
    const result = await exchangeOmpOAuthCode({
      tokenUrl: 'https://api.devin.ai/auth/cli/token',
      code: 'code-1',
      codeVerifier: 'verifier-1',
      redirectUri: 'http://127.0.0.1:59653/callback',
      fetchImpl,
    });
    expect(capturedBody).toMatchObject({
      grant_type: 'authorization_code',
      code: 'code-1',
      code_verifier: 'verifier-1',
    });
    expect(result.accessToken).toBe('access-1');
    expect(result.refreshToken).toBe('refresh-1');
    expect(result.tokenType).toBe('Bearer');
    expect(result.expiresAt).toBeGreaterThanOrEqual(before + 3_600_000);
  });

  it('非 2xx 或缺少 access token 时抛错', async () => {
    const failingFetch: OmpFetch = async () =>
      new Response('invalid_grant', { status: 400 });
    await expect(
      exchangeOmpOAuthCode({
        tokenUrl: 'https://example.test/token',
        code: 'bad',
        codeVerifier: 'v',
        fetchImpl: failingFetch,
      }),
    ).rejects.toThrow(/400/);

    const emptyFetch: OmpFetch = async () =>
      new Response(JSON.stringify({ token_type: 'Bearer' }), { status: 200 });
    await expect(
      exchangeOmpOAuthCode({
        tokenUrl: 'https://example.test/token',
        code: 'c',
        codeVerifier: 'v',
        fetchImpl: emptyFetch,
      }),
    ).rejects.toThrow(/no access token/);
  });
});

describe('pollOmpDeviceCodeFlow', () => {
  it('pending 后 complete 返回真实结果', async () => {
    const clock = fakeClock();
    const results: OmpDeviceCodePollResult<string>[] = [
      { status: 'pending' },
      { status: 'pending' },
      { status: 'complete', value: 'token-1' },
    ];
    let polls = 0;
    const value = await pollOmpDeviceCodeFlow({
      poll: () => results[polls++] ?? { status: 'failed', message: 'no result' },
      intervalSeconds: 1,
      expiresInSeconds: 10,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(value).toBe('token-1');
    expect(polls).toBe(3);
    expect(clock.sleeps).toEqual([1_000, 1_000]);
  });

  it('slow_down 增大轮询间隔', async () => {
    const clock = fakeClock();
    const results: OmpDeviceCodePollResult<string>[] = [
      { status: 'slow_down' },
      { status: 'complete', value: 'token-2' },
    ];
    let polls = 0;
    const value = await pollOmpDeviceCodeFlow({
      poll: () => results[polls++] ?? { status: 'failed', message: 'no result' },
      intervalSeconds: 1,
      expiresInSeconds: 20,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(value).toBe('token-2');
    expect(clock.sleeps).toEqual([6_000]);
  });

  it('过期抛 timeout，failed 抛 failed，取消抛 cancelled', async () => {
    const clock = fakeClock();
    await expect(
      pollOmpDeviceCodeFlow({
        poll: () => ({ status: 'pending' }),
        intervalSeconds: 1,
        expiresInSeconds: 3,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toMatchObject({ kind: 'timeout' });

    await expect(
      pollOmpDeviceCodeFlow({
        poll: () => ({ status: 'failed', message: 'access_denied' }),
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toMatchObject({ kind: 'failed' });

    const controller = new AbortController();
    controller.abort();
    await expect(
      pollOmpDeviceCodeFlow({
        poll: () => ({ status: 'pending' }),
        signal: controller.signal,
        now: clock.now,
        sleep: clock.sleep,
      }),
    ).rejects.toBeInstanceOf(OmpDeviceCodeError);
  });
});
