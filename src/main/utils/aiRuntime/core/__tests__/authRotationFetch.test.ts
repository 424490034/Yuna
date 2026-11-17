/**
 * 鉴权池 fetch 单测（失败轮转、请求改写、请求体复用）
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
  createAuthRotationSelector,
  extractRequestKey,
  isAuthFailureStatus,
  withAuthKeyRotation,
} from '../authRotationFetch';
import {
  clearAccessTokenRefreshHandlers,
  registerAccessTokenRefreshHandler,
} from '../providerTokenRefreshHook';

/** 构造按序返回状态码的假 fetch */
function makeFetch(statuses: number[]): {
  fetchImpl: typeof fetch;
  calls: Request[];
} {
  const queue = [...statuses];
  const calls: Request[] = [];
  const impl = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init);
    calls.push(request.clone());
    const status = queue.shift() ?? 200;
    return new Response(status >= 400 ? 'error' : 'ok', { status });
  };
  return { fetchImpl: impl as typeof fetch, calls };
}

describe('authRotationFetch', () => {
  beforeEach(() => {
    clearAuthRotationState();
    clearAccessTokenRefreshHandlers();
  });

  it('判定凭据失败状态', () => {
    expect(isAuthFailureStatus(401)).toBe(true);
    expect(isAuthFailureStatus(403)).toBe(true);
    expect(isAuthFailureStatus(429)).toBe(true);
    expect(isAuthFailureStatus(500)).toBe(false);
    expect(isAuthFailureStatus(200)).toBe(false);
  });

  it('401 后轮转到下一个 Key 并成功', async () => {
    const { fetchImpl, calls } = makeFetch([401, 200]);
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k2'], fetchImpl);
    const response = await fetchWithRotation('https://api.test/v1/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer k1' },
      body: '{"a":1}',
    });
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer k1');
    expect(calls[1]?.headers.get('authorization')).toBe('Bearer k2');
  });

  it('401 先原地刷新同一凭据再重试（单 Key 也生效）', async () => {
    registerAccessTokenRefreshHandler('openai', async () => 'k2');
    const { fetchImpl, calls } = makeFetch([401, 200]);
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1'], fetchImpl);
    const response = await fetchWithRotation('https://api.test/v1/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer k1' },
      body: '{}',
    });
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.headers.get('authorization')).toBe('Bearer k2');
  });

  it('429 后轮转 x-api-key', async () => {
    const { fetchImpl, calls } = makeFetch([429, 200]);
    const fetchWithRotation = withAuthKeyRotation('anthropic', ['a1', 'a2'], fetchImpl);
    await fetchWithRotation('https://api.test/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': 'a1' },
      body: '{}',
    });
    expect(calls[1]?.headers.get('x-api-key')).toBe('a2');
  });

  it('轮转到兄弟账号时触发账号切换回调', async () => {
    const { fetchImpl } = makeFetch([401, 200]);
    const onAccountSwitch = jest.fn();
    const fetchWithRotation = withAuthKeyRotation(
      'openai',
      ['k1', 'k2'],
      fetchImpl,
      { onAccountSwitch },
    );
    await fetchWithRotation('https://api.test/v1/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer k1' },
      body: '{}',
    });
    expect(onAccountSwitch).toHaveBeenCalledWith('k1', 'k2');
  });

  it('非凭据失败不轮转', async () => {
    const { fetchImpl, calls } = makeFetch([500]);
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k2'], fetchImpl);
    const response = await fetchWithRotation('https://api.test/v1', {
      headers: { Authorization: 'Bearer k1' },
    });
    expect(response.status).toBe(500);
    expect(calls).toHaveLength(1);
  });

  it('URL 查询参数中的 Key 也会轮转', async () => {
    const { fetchImpl, calls } = makeFetch([403, 200]);
    const fetchWithRotation = withAuthKeyRotation('google', ['g1', 'g2'], fetchImpl);
    await fetchWithRotation('https://api.test/v1beta?key=g1', { method: 'GET' });
    expect(new URL(calls[1]!.url).searchParams.get('key')).toBe('g2');
  });

  it('轮转时请求体保持一致', async () => {
    const { fetchImpl, calls } = makeFetch([401, 200]);
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k2'], fetchImpl);
    await fetchWithRotation('https://api.test/v1', {
      method: 'POST',
      headers: { Authorization: 'Bearer k1', 'content-type': 'application/json' },
      body: '{"message":"hi"}',
    });
    expect(await calls[1]?.text()).toBe('{"message":"hi"}');
  });

  it('成功后下一请求优先使用粘性 Key', async () => {
    const { fetchImpl, calls } = makeFetch([401, 200, 200]);
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k2'], fetchImpl);
    const init = {
      method: 'POST',
      headers: { Authorization: 'Bearer k1' },
      body: '{}',
    };
    await fetchWithRotation('https://api.test/v1', init);
    await fetchWithRotation('https://api.test/v1', init);
    expect(calls[2]?.headers.get('authorization')).toBe('Bearer k2');
  });

  it('无法从请求中提取 Key 时原样透传', async () => {
    const { fetchImpl, calls } = makeFetch([200]);
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k2'], fetchImpl);
    await fetchWithRotation('https://api.test/v1', {
      headers: { Authorization: 'Bearer unknown' },
    });
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer unknown');
  });

  it('extractRequestKey 支持 URL 查询参数', () => {
    expect(
      extractRequestKey('https://api.test?key=g2', new Headers(), ['g1', 'g2']),
    ).toBe('g2');
  });

  describe('真实当前账户切换（currentAccountKey）', () => {
    it('兄弟账号 B 冷却回切主 Key A：以真实 current→selected 触发一次回调', () => {
      let current = 'k1';
      const onAccountSwitch = jest.fn();
      const selector = createAuthRotationSelector('openai', ['k1', 'k2'], {
        onAccountSwitch,
        currentAccountKey: () => current,
        primaryKey: 'k1',
      });
      // info 第一轮：主 Key 冷却，选择兄弟账号 k2
      selector?.markFailure('k1');
      expect(selector?.select().key).toBe('k2');
      expect(onAccountSwitch).toHaveBeenLastCalledWith('k1', 'k2');
      current = 'k2';

      // info 第二轮：主 Key 恢复、兄弟账号冷却，回切主 Key
      selector?.markSuccess('k1');
      selector?.markFailure('k2');
      onAccountSwitch.mockClear();
      expect(selector?.select().key).toBe('k1');
      expect(onAccountSwitch).toHaveBeenCalledTimes(1);
      expect(onAccountSwitch).toHaveBeenCalledWith('k2', 'k1');

      // info 同账号继续选择不重复回调
      current = 'k1';
      onAccountSwitch.mockClear();
      expect(selector?.select().key).toBe('k1');
      expect(onAccountSwitch).not.toHaveBeenCalled();
    });
  });

  describe('主 Key 回收（opt-in）', () => {
    const ROTATION_URL = 'https://api.test/v1/chat';
    /** 构造携带主 Key 的请求初始化 */
    const makeInit = (primaryKey: string) => ({
      method: 'POST' as const,
      headers: { Authorization: `Bearer ${primaryKey}` },
      body: '{}',
    });

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('开启后主 Key 冷却期间不回切（兄弟 Key 继续承接）', async () => {
      const { fetchImpl, calls } = makeFetch([401, 200, 200]);
      const fetchWithRotation = withAuthKeyRotation(
        'openai',
        ['k1', 'k2'],
        fetchImpl,
        { reclaimPrimaryKey: true },
      );
      // info 第一轮：主 Key k1 失败进冷却，轮转到 k2 成功
      await fetchWithRotation(ROTATION_URL, makeInit('k1'));
      jest.advanceTimersByTime(1_000);
      // info 第二轮：k1 仍在冷却，回收判定不胜出，流量粘在 k2
      await fetchWithRotation(ROTATION_URL, makeInit('k1'));
      expect(calls[2]?.headers.get('authorization')).toBe('Bearer k2');
    });

    it('开启后主 Key 排名胜出（恢复健康）时回切主 Key', async () => {
      const { fetchImpl, calls } = makeFetch([401, 200, 200]);
      const fetchWithRotation = withAuthKeyRotation(
        'openai',
        ['k1', 'k2'],
        fetchImpl,
        { reclaimPrimaryKey: true },
      );
      // info 第一轮：主 Key k1 失败进冷却，轮转到 k2 成功
      await fetchWithRotation(ROTATION_URL, makeInit('k1'));
      // info 越过冷却期（30s 基数），主 Key 恢复健康
      jest.advanceTimersByTime(31_000);
      // info 第二轮：k1 恢复即粘性排名胜出，流量回收回主 Key
      await fetchWithRotation(ROTATION_URL, makeInit('k1'));
      expect(calls[2]?.headers.get('authorization')).toBe('Bearer k1');
    });

    it('未开启（默认）时主 Key 恢复也不回切，保持粘性零变化', async () => {
      const { fetchImpl, calls } = makeFetch([401, 200, 200]);
      const fetchWithRotation = withAuthKeyRotation(
        'openai',
        ['k1', 'k2'],
        fetchImpl,
      );
      // info 第一轮：主 Key k1 失败进冷却，轮转到 k2 成功
      await fetchWithRotation(ROTATION_URL, makeInit('k1'));
      jest.advanceTimersByTime(31_000);
      // info 第二轮：默认粘性优先上次成功 Key，k1 恢复也不回切
      await fetchWithRotation(ROTATION_URL, makeInit('k1'));
      expect(calls[2]?.headers.get('authorization')).toBe('Bearer k2');
    });
  });
});
