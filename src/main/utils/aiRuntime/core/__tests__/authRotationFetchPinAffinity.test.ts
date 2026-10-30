/**
 * 鉴权池 fetch 钉账户亲和单测（fake pool 注入）
 *
 * 覆盖：亲和命中改写 / 失效解钉回退 / 未注册零变化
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

// info 注入 fake 池：poolFor 内部经 createAuthPool 建池，mock 后亲和选路可编程断言
jest.mock('../authPoolCore', () => {
  const pool = {
    register: jest.fn(),
    markSuccess: jest.fn(),
    markFailure: jest.fn(),
    select: jest.fn(),
    getAccount: jest.fn(),
    health: jest.fn(),
    clear: jest.fn(),
  };
  return { createAuthPool: () => pool };
});

import {
  clearAuthRotationState,
  withAuthKeyRotation,
} from '../authRotationFetch';
import { createAuthPool } from '../authPoolCore';
import type { AuthPool } from '../authPoolCore';
import {
  clearTurnPinnedAccountKey,
  registerTurnPinnedAccountKey,
} from '../credentialPinCore';

/** 获取注入的 fake 池单例 */
function getFakePool(): AuthPool {
  return createAuthPool() as unknown as AuthPool;
}

/** 构造记录调用并返回 200 的假 fetch */
function makeOkFetch(): { fetchImpl: typeof fetch; calls: Request[] } {
  const calls: Request[] = [];
  const impl = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init);
    calls.push(request.clone());
    return new Response('ok', { status: 200 });
  };
  return { fetchImpl: impl as typeof fetch, calls };
}

describe('authRotationFetch 钉账户亲和（fake pool）', () => {
  let pool: AuthPool;

  beforeEach(() => {
    clearAuthRotationState();
    clearTurnPinnedAccountKey();
    pool = getFakePool();
    (pool.select as jest.Mock).mockReset();
    (pool.getAccount as jest.Mock).mockReset();
  });

  afterEach(() => {
    clearTurnPinnedAccountKey();
  });

  it('钉住账户健康时亲和命中并改写请求到钉住 Key', async () => {
    registerTurnPinnedAccountKey('openai', 'k-pin');
    (pool.getAccount as jest.Mock).mockReturnValue({ id: 'k-pin', providerId: 'openai' });
    (pool.select as jest.Mock).mockReturnValue({
      accountId: 'k-pin',
      degraded: false,
      message: '',
    });
    const { fetchImpl, calls } = makeOkFetch();
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k-pin'], fetchImpl);
    await fetchWithRotation('https://api.test/v1/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer k1' },
      body: '{}',
    });
    // info 亲和查询必须携带钉住 Key（粘性偏好），命中后请求改写到钉住账户
    expect(pool.select).toHaveBeenCalledWith(
      expect.objectContaining({ affinityAccountId: 'k-pin' }),
    );
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer k-pin');
  });

  it('钉住账户失效时解钉并回退现状选路（bit-identical）', async () => {
    registerTurnPinnedAccountKey('openai', 'k-pin');
    // info 钉住账户已移出池（登出/注销）：查询面解钉，选路走现状表达式
    (pool.getAccount as jest.Mock).mockReturnValue(undefined);
    (pool.select as jest.Mock).mockReturnValue({
      accountId: 'k1',
      degraded: false,
      message: '',
    });
    const { fetchImpl, calls } = makeOkFetch();
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k-pin'], fetchImpl);
    await fetchWithRotation('https://api.test/v1/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer k1' },
      body: '{}',
    });
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer k1');
    // info 现状表达式参数（未注册钉时 affinity = lastGoodKey ?? sdkKey）
    expect(pool.select).toHaveBeenCalledWith({ affinityAccountId: 'k1' });
    // info 解钉生效：注册已清除
    expect(pool.getAccount).toHaveBeenCalledTimes(1);
  });

  it('未注册钉账户时行为与现状完全一致', async () => {
    (pool.getAccount as jest.Mock).mockReturnValue({ id: 'k1', providerId: 'openai' });
    (pool.select as jest.Mock).mockReturnValue({
      accountId: 'k1',
      degraded: false,
      message: '',
    });
    const { fetchImpl, calls } = makeOkFetch();
    const fetchWithRotation = withAuthKeyRotation('openai', ['k1', 'k-pin'], fetchImpl);
    await fetchWithRotation('https://api.test/v1/chat', {
      method: 'POST',
      headers: { Authorization: 'Bearer k1' },
      body: '{}',
    });
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer k1');
    // info 未注册零接触：亲和解析不触发池查询，选路参数与现状一致
    expect(pool.getAccount).not.toHaveBeenCalled();
    expect(pool.select).toHaveBeenCalledTimes(1);
    expect(pool.select).toHaveBeenCalledWith({ affinityAccountId: 'k1' });
  });
});
