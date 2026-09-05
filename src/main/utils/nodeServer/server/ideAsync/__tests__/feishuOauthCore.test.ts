/**
 * feishuOauthCore 测试 — 授权 URL 构造 / state / 本地回调 server / token 交换
 */
import http from 'node:http';
import {
  FEISHU_OAUTH_PATH,
  FEISHU_OAUTH_PORT,
  buildFeishuAuthorizeUrl,
  createFeishuState,
  exchangeFeishuCode,
  fetchFeishuUserInfo,
  refreshFeishuUserToken,
  startFeishuLocalServer,
} from '../feishuOauthCore';

/** 本地 GET 便捷封装（测试回调 server 用；agent:false 防 keep-alive 阻塞 worker 退出） */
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

describe('feishuOauthCore', () => {
  it('buildFeishuAuthorizeUrl 携带 app_id/redirect_uri/state', () => {
    const url = new URL(
      buildFeishuAuthorizeUrl({ appId: 'cli_a', appSecret: 's', redirectUri: 'http://localhost:1456/cb', state: 'st1' }),
    );
    expect(url.searchParams.get('app_id')).toBe('cli_a');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:1456/cb');
    expect(url.searchParams.get('state')).toBe('st1');
  });

  it('createFeishuState 非空且不重复', () => {
    const a = createFeishuState();
    const b = createFeishuState();
    expect(a.length).toBeGreaterThan(0);
    expect(a).not.toBe(b);
  });

  it('startFeishuLocalServer 启动并接收匹配 state 的 code', async () => {
    const server = await startFeishuLocalServer('ok-state');
    expect(server).not.toBeNull();
    const waitPromise = server!.waitForCode(5000);
    await httpGet(`http://localhost:${FEISHU_OAUTH_PORT}${FEISHU_OAUTH_PATH}?state=ok-state&code=c123`);
    const result = await waitPromise;
    expect(result?.code).toBe('c123');
    server!.close();
  });

  it('startFeishuLocalServer 拒绝 state 不匹配', async () => {
    const server = await startFeishuLocalServer('expect-state');
    const resp = await httpGet(
      `http://localhost:${FEISHU_OAUTH_PORT}${FEISHU_OAUTH_PATH}?state=wrong&code=x`,
    );
    expect(resp.status).toBe(400);
    server!.close();
  });

  it('exchangeFeishuCode 成功换 token', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 0,
        access_token: 'uat',
        refresh_token: 'urt',
        expires_in: 7200,
      }),
    }) as unknown as typeof fetch;
    const result = await exchangeFeishuCode({ appId: 'a', appSecret: 's', code: 'c', redirectUri: 'r' });
    expect(result.userAccessToken).toBe('uat');
    expect(result.userRefreshToken).toBe('urt');
    expect(result.expiresAtMs).toBeGreaterThan(Date.now());
  });

  it('exchangeFeishuCode 缺字段时抛错', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 1, msg: 'bad code' }),
    }) as unknown as typeof fetch;
    await expect(
      exchangeFeishuCode({ appId: 'a', appSecret: 's', code: 'c', redirectUri: 'r' }),
    ).rejects.toThrow('字段缺失');
  });

  it('fetchFeishuUserInfo 返回 open_id/name', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 0, data: { open_id: 'ou_1', name: '张三' } }),
    }) as unknown as typeof fetch;
    const info = await fetchFeishuUserInfo('tok');
    expect(info).toEqual({ openId: 'ou_1', name: '张三' });
  });

  it('fetchFeishuUserInfo 失败时返回空对象', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('network')) as unknown as typeof fetch;
    const info = await fetchFeishuUserInfo('tok');
    expect(info).toEqual({});
  });

  it('refreshFeishuUserToken 成功续签（JSON 请求携带 grant_type=refresh_token）', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 0,
        access_token: 'uat2',
        refresh_token: 'urt2',
        expires_in: 7200,
      }),
    }) as unknown as jest.Mock;
    const result = await refreshFeishuUserToken({
      appId: 'cli_a',
      appSecret: 'sec',
      refreshToken: 'urt1',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/authen/v2/oauth/token');
    const body = JSON.parse(String(init.body)) as Record<string, string>;
    expect(body.grant_type).toBe('refresh_token');
    expect(body.client_id).toBe('cli_a');
    expect(body.refresh_token).toBe('urt1');
    expect(result.userAccessToken).toBe('uat2');
    expect(result.userRefreshToken).toBe('urt2');
    expect(result.expiresAtMs).toBeGreaterThan(Date.now());
  });

  it('refreshFeishuUserToken 字段缺失时抛错', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 1, msg: 'bad refresh token' }),
    }) as unknown as typeof fetch;
    await expect(
      refreshFeishuUserToken({ appId: 'a', appSecret: 's', refreshToken: 'r', fetchImpl: fetchMock }),
    ).rejects.toThrow('字段缺失');
  });
});
