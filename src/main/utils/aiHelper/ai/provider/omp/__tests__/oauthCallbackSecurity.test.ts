/**
 * OAuth 回调安全语义单测：恒定时间 state / access_denied=取消 / 伪造忽略 / 超时 / 登出失败仍移除。
 *
 * @jest-environment node
 */
import {
  awaitOmpOAuthCallback,
  parseOmpCallbackInput,
  resolveOmpOAuthCallback,
  runOmpSignOut,
} from '../oauthFlow';
import type { OmpOAuthCredential } from '../credentialGate';

describe('parseOmpCallbackInput', () => {
  it('解析完整 URL / 查询串 / 原生 scheme / 裸授权码', () => {
    expect(parseOmpCallbackInput('https://app.example/callback?code=c1&state=s1')).toEqual({
      code: 'c1',
      state: 's1',
    });
    expect(parseOmpCallbackInput('code=c2&state=s2')).toEqual({ code: 'c2', state: 's2' });
    expect(parseOmpCallbackInput('yuan://oauth/callback?error=access_denied&state=s3')).toEqual({
      error: 'access_denied',
      state: 's3',
    });
    expect(parseOmpCallbackInput('raw-code-1')).toEqual({ code: 'raw-code-1' });
  });

  it('空输入/无查询参数的 URL 返回空对象', () => {
    expect(parseOmpCallbackInput('')).toEqual({});
    expect(parseOmpCallbackInput('https://app.example/callback')).toEqual({});
  });
});

describe('resolveOmpOAuthCallback', () => {
  it('state 匹配的授权码回调返回 ok', () => {
    expect(resolveOmpOAuthCallback('code=c1&state=s1', 's1')).toEqual({
      kind: 'ok',
      code: 'c1',
      state: 's1',
    });
  });

  it('state 不匹配的授权码回调返回失败（CSRF）', () => {
    expect(resolveOmpOAuthCallback('code=c1&state=forged', 's1')).toMatchObject({
      kind: 'failed',
      code: 'state_mismatch',
    });
    expect(resolveOmpOAuthCallback('code=c1', 's1')).toMatchObject({
      kind: 'failed',
      code: 'state_mismatch',
    });
  });

  it('access_denied 且 state 匹配 → 取消（不是失败）', () => {
    expect(resolveOmpOAuthCallback('error=access_denied&state=s1', 's1')).toEqual({
      kind: 'canceled',
      reason: 'Sign-in canceled (access_denied)',
    });
  });

  it('access_denied 但 state 不匹配 → 忽略继续等待（防伪造取消）', () => {
    expect(resolveOmpOAuthCallback('error=access_denied&state=forged', 's1')).toEqual({
      kind: 'ignored',
      reason: 'state_mismatch',
    });
  });

  it('其他错误且 state 匹配 → 失败并保留错误码', () => {
    expect(
      resolveOmpOAuthCallback('error=server_error&error_description=boom&state=s1', 's1'),
    ).toMatchObject({
      kind: 'failed',
      code: 'server_error',
    });
  });

  it('缺少证书码的回调返回 missing_code', () => {
    expect(resolveOmpOAuthCallback('state=s1', 's1')).toMatchObject({
      kind: 'failed',
      code: 'missing_code',
    });
  });
});

describe('awaitOmpOAuthCallback', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('超时返回 timeout（失败语义）', async () => {
    jest.useFakeTimers();
    const pending = awaitOmpOAuthCallback(
      () => new Promise<string>(() => undefined),
      's1',
      { timeoutMs: 5_000 },
    );
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(pending).resolves.toMatchObject({ kind: 'timeout' });
  });

  it('调用方取消返回 aborted', async () => {
    const controller = new AbortController();
    const pending = awaitOmpOAuthCallback(
      () => new Promise<string>(() => undefined),
      's1',
      { signal: controller.signal },
    );
    controller.abort();
    await expect(pending).resolves.toMatchObject({ kind: 'failed', code: 'aborted' });
  });

  it('回调到达后按 state 判定', async () => {
    await expect(
      awaitOmpOAuthCallback(async () => 'code=c1&state=s1', 's1', { timeoutMs: 5_000 }),
    ).resolves.toEqual({ kind: 'ok', code: 'c1', state: 's1' });
  });
});

describe('runOmpSignOut', () => {
  const credential: OmpOAuthCredential = { accessToken: 'access-1' };

  it('signOut hook 抛错仍移除本地凭据并回传 signOutError', async () => {
    const remove = jest.fn();
    const result = await runOmpSignOut({
      credential,
      remove,
      hook: async () => {
        throw new Error('upstream down');
      },
    });
    expect(result).toEqual({ removed: true, signOutError: 'upstream down' });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('无凭据时 removed=false 且不调用 hook/remove', async () => {
    const remove = jest.fn();
    const hook = jest.fn(async () => undefined);
    const result = await runOmpSignOut({ credential: undefined, remove, hook });
    expect(result).toEqual({ removed: false });
    expect(remove).not.toHaveBeenCalled();
    expect(hook).not.toHaveBeenCalled();
  });

  it('hook 成功时正常移除且无错误', async () => {
    const remove = jest.fn();
    const result = await runOmpSignOut({
      credential,
      remove,
      hook: async () => undefined,
    });
    expect(result).toEqual({ removed: true });
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
