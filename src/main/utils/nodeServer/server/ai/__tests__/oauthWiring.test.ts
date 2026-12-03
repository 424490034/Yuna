/**
 * OMP 浏览器 PKCE 登录/登出接线测试：本机假回调 + 注入 fetch/浏览器/存储。
 *
 * @jest-environment node
 */
jest.mock('../../../store/basicsModel', () => {
  const data = new Map<string, unknown>();
  return {
    store: {
      get: (key: string) => data.get(key),
      set: (key: string, value: unknown) => {
        data.set(key, value);
      },
      delete: (key: string) => {
        data.delete(key);
      },
      has: (key: string) => data.has(key),
    },
  };
});

import type { OmpOAuthCredential } from '../../../../aiHelper/ai/provider/omp/credentialGate';
import type { OmpOAuthCredentialStore } from '../../../../aiHelper/ai/provider/omp/credentialStore';
import type { OmpFetch } from '../../../../aiHelper/ai/provider/omp/oauthFlow';
import {
  handleOmpProviderRequest,
  type OmpProviderLoginResult,
  type OmpProviderLogoutResult,
} from '../ompProvider';

// info 内存凭据存储（可预置初始凭据）
function createMemoryStore(
  initial: Record<string, OmpOAuthCredential> = {},
): OmpOAuthCredentialStore {
  const values = new Map<string, OmpOAuthCredential>(Object.entries(initial));
  return {
    load: (providerId) => values.get(providerId),
    save: (providerId, credential) => {
      values.set(providerId, credential);
      return { ok: true };
    },
    remove: (providerId) => {
      values.delete(providerId);
    },
  };
}

// info 从授权 URL 提取回调地址与 state
function callbackFromAuthUrl(authUrl: string): { redirect: string; state: string } {
  const url = new URL(authUrl);
  const redirect = url.searchParams.get('redirect_uri');
  const state = url.searchParams.get('state');
  if (!redirect || !state) {
    throw new Error('authorize url missing redirect_uri/state');
  }
  return { redirect, state };
}

// info 构造返回固定令牌的 fetch 替身并记录请求体
function tokenFetch(
  bodies: Array<Record<string, unknown>>,
  token = 'jwt-token',
): OmpFetch {
  return async (_input, init) => {
    bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
    return new Response(JSON.stringify({ token }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

// info 命中本地回调服务
async function hitCallback(redirect: string, query: string): Promise<void> {
  await fetch(`${redirect}?${query}`);
}

describe('handleOmpProviderRequest - oauth_browser 登录', () => {
  it('PKCE 回调成功并加密保存令牌', async () => {
    const store = createMemoryStore();
    const bodies: Array<Record<string, unknown>> = [];
    const openExternal = async (authUrl: string): Promise<void> => {
      const { redirect, state } = callbackFromAuthUrl(authUrl);
      await hitCallback(redirect, `code=real-code&state=${encodeURIComponent(state)}`);
    };
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'devin' },
      {
        env: {},
        now: 1_000,
        credentialStore: store,
        openExternal,
        oauthFetch: tokenFetch(bodies),
      },
    )) as OmpProviderLoginResult;

    expect(result).toMatchObject({ success: true });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ code: 'real-code' });
    expect(bodies[0]?.grant_type).toBeUndefined();
    expect(bodies[0]?.redirect_uri).toBeUndefined();
    expect(typeof bodies[0]?.code_verifier).toBe('string');
    const saved = store.load('devin');
    expect(saved?.accessToken).toBe('jwt-token');
    expect(saved?.expiresAt).toBeGreaterThan(1_000);
  });

  it('伪造 state 的授权码回调不结束真实等待', async () => {
    const store = createMemoryStore();
    const bodies: Array<Record<string, unknown>> = [];
    const openExternal = async (authUrl: string): Promise<void> => {
      const { redirect, state } = callbackFromAuthUrl(authUrl);
      await hitCallback(redirect, 'code=forged&state=forged');
      await hitCallback(redirect, `code=real-code&state=${encodeURIComponent(state)}`);
    };
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'devin' },
      {
        env: {},
        now: 1_000,
        credentialStore: store,
        openExternal,
        oauthFetch: tokenFetch(bodies),
      },
    )) as OmpProviderLoginResult;

    expect(result).toMatchObject({ success: true });
    expect(bodies[0]).toMatchObject({ code: 'real-code' });
  });

  it('access_denied 且 state 匹配视为取消', async () => {
    const store = createMemoryStore();
    const openExternal = async (authUrl: string): Promise<void> => {
      const { redirect, state } = callbackFromAuthUrl(authUrl);
      await hitCallback(
        redirect,
        `error=access_denied&state=${encodeURIComponent(state)}`,
      );
    };
    const oauthFetch: OmpFetch = async () => {
      throw new Error('token exchange should not run');
    };
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'devin' },
      { env: {}, now: 1_000, credentialStore: store, openExternal, oauthFetch },
    )) as OmpProviderLoginResult;

    expect(result).toMatchObject({ success: false, reason: 'oauth_canceled' });
    expect(store.load('devin')).toBeUndefined();
  });

  it('等待回调超时返回 oauth_timeout', async () => {
    const store = createMemoryStore();
    const openExternal = async (): Promise<void> => undefined;
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'devin' },
      {
        env: {},
        now: 1_000,
        credentialStore: store,
        openExternal,
        loginTimeoutMs: 50,
      },
    )) as OmpProviderLoginResult;

    expect(result).toMatchObject({ success: false, reason: 'oauth_timeout' });
    expect(store.load('devin')).toBeUndefined();
  });

  it('安全存储不可用时拒绝保存并明确失败', async () => {
    const openExternal = async (authUrl: string): Promise<void> => {
      const { redirect, state } = callbackFromAuthUrl(authUrl);
      await hitCallback(redirect, `code=real-code&state=${encodeURIComponent(state)}`);
    };
    const failingStore: OmpOAuthCredentialStore = {
      load: () => undefined,
      save: () => ({ ok: false, error: 'safe-storage-unavailable' }),
      remove: () => undefined,
    };
    const result = (await handleOmpProviderRequest(
      { action: 'login', providerId: 'devin' },
      {
        env: {},
        now: 1_000,
        credentialStore: failingStore,
        openExternal,
        oauthFetch: tokenFetch([]),
      },
    )) as OmpProviderLoginResult;

    expect(result).toMatchObject({
      success: false,
      reason: 'credential_storage_unavailable',
    });
  });
});

describe('handleOmpProviderRequest - logout', () => {
  it('上游撤销失败仍移除本地凭据并返回 signOutError', async () => {
    const store = createMemoryStore({ devin: { accessToken: 'access-1' } });
    const result = (await handleOmpProviderRequest(
      { action: 'logout', providerId: 'devin' },
      {
        env: {},
        credentialStore: store,
        signOutHook: async () => {
          throw new Error('upstream down');
        },
      },
    )) as OmpProviderLogoutResult;

    expect(result).toMatchObject({
      success: true,
      removed: true,
      signOutError: 'upstream down',
    });
    expect(store.load('devin')).toBeUndefined();
  });

  it('无凭据时不调用移除且 removed=false', async () => {
    const store = createMemoryStore();
    const result = (await handleOmpProviderRequest(
      { action: 'logout', providerId: 'devin' },
      { env: {}, credentialStore: store },
    )) as OmpProviderLogoutResult;

    expect(result).toMatchObject({ success: true, removed: false });
  });
});
