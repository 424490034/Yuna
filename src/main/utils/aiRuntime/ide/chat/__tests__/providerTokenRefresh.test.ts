/**
 * providerTokenRefresh 测试 — 过期判定 / 三通道刷新 / 协调器写回与去重
 */

// info mock 前缀变量：jest.mock 工厂允许引用（jest 约定）
const mockStoreData = new Map<string, unknown>();

jest.mock('electron-store', () => ({
  __esModule: true,
  default: class MockStore {
    get = (key: string): unknown => mockStoreData.get(key);
    set = (key: string, value: unknown): void => {
      mockStoreData.set(key, value);
    };
  },
}));

jest.mock('../../../../logger', () => ({
  aiLogger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import {
  isTokenExpiring,
  mergeRefreshExpiresAt,
  ProviderTokenRefreshError,
  refreshAntigravityToken,
  refreshClaudeToken,
  refreshCodexToken,
} from '../providerTokenRefreshCore';
import { ensureFreshIdeProviderToken, resetProviderTokenRefreshStateForTests } from '../providerTokenRefreshService';

const SETTINGS_KEY = 'IDE_YUNA_SETTINGS_STORE';

/** 构造 fetch mock（返回 token 响应） */
function mockFetchResponse(payload: Record<string, unknown>, ok = true, status = 200): jest.Mock {
  return jest.fn().mockResolvedValue({
    ok,
    status,
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  }) as unknown as jest.Mock;
}

beforeEach(() => {
  mockStoreData.clear();
  resetProviderTokenRefreshStateForTests();
  (global as { fetch?: unknown }).fetch = undefined;
});

describe('isTokenExpiring', () => {
  it('已过期判定为 true', () => {
    expect(isTokenExpiring(Date.now() - 1000, Date.now())).toBe(true);
  });

  it('临期（5 分钟内）判定为 true', () => {
    expect(isTokenExpiring(Date.now() + 60_000, Date.now())).toBe(true);
  });

  it('新鲜 token 判定为 false', () => {
    expect(isTokenExpiring(Date.now() + 3_600_000, Date.now())).toBe(false);
  });

  it('非法/缺省 expiresAt 判定为 false', () => {
    expect(isTokenExpiring(undefined, Date.now())).toBe(false);
    expect(isTokenExpiring('abc', Date.now())).toBe(false);
    expect(isTokenExpiring(0, Date.now())).toBe(false);
  });
});

describe('refreshCodexToken', () => {
  it('form 请求携带 grant_type/client_id/refresh_token', async () => {
    const fetchMock = mockFetchResponse({ access_token: 'a', expires_in: 3600 });
    const result = await refreshCodexToken('rt1', fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://auth.openai.com/oauth/token');
    expect(String(init.body)).toContain('grant_type=refresh_token');
    expect(String(init.body)).toContain('client_id=app_EMoamEEZ73f0CkXaXp7hrann');
    expect(String(init.body)).toContain('refresh_token=rt1');
    expect(result.accessToken).toBe('a');
    expect(result.expiresAtMs).toBeGreaterThan(Date.now());
  });
});

describe('refreshClaudeToken', () => {
  it('JSON 请求携带 grant_type 与 client_id', async () => {
    const fetchMock = mockFetchResponse({
      access_token: 'a',
      refresh_token: 'rt2',
      expires_in: 3600,
    });
    const result = await refreshClaudeToken('rt1', fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://platform.claude.com/v1/oauth/token');
    const body = JSON.parse(String(init.body)) as Record<string, string>;
    expect(body.grant_type).toBe('refresh_token');
    expect(body.refresh_token).toBe('rt1');
    expect(result.refreshToken).toBe('rt2');
  });
});

describe('refreshAntigravityToken', () => {
  it('form 请求携带 client_secret', async () => {
    const fetchMock = mockFetchResponse({ access_token: 'a', expires_in: 3600 });
    const result = await refreshAntigravityToken('rt1', fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(String(init.body)).toContain('client_secret=');
    expect(result.accessToken).toBe('a');
  });
});

describe('刷新失败', () => {
  it('非 2xx 抛错', async () => {
    const fetchMock = mockFetchResponse({}, false, 401);
    await expect(refreshCodexToken('rt1', fetchMock as unknown as typeof fetch)).rejects.toThrow(
      'token 刷新失败',
    );
  });

  it('字段缺失抛错', async () => {
    const fetchMock = mockFetchResponse({ refresh_token: 'r' });
    await expect(refreshClaudeToken('rt1', fetchMock as unknown as typeof fetch)).rejects.toThrow(
      '字段缺失',
    );
  });
});

describe('ensureFreshIdeProviderToken（协调器）', () => {
  it('临期 oauth provider 触发刷新并写回 store', async () => {
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm1',
      models: {
        providers: [
          {
            id: 'p1',
            apiKey: 'old',
            oauthAuth: {
              provider: 'claude',
              accessToken: 'old',
              refreshToken: 'rt1',
              expiresAt: Date.now() + 60_000,
            },
          },
        ],
        entries: [{ id: 'm1', providerId: 'p1' }],
      },
    });
    const fetchMock = mockFetchResponse({ access_token: 'new', expires_in: 3600 });
    (global as { fetch?: unknown }).fetch = fetchMock;

    await ensureFreshIdeProviderToken('m1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const snapshot = mockStoreData.get(SETTINGS_KEY) as {
      models: { providers: Array<{ apiKey: string; oauthAuth: Record<string, unknown> }> };
    };
    expect(snapshot.models.providers[0].apiKey).toBe('new');
    expect(snapshot.models.providers[0].oauthAuth.accessToken).toBe('new');
    expect(snapshot.models.providers[0].oauthAuth.expiresAt).toBeGreaterThan(Date.now());
    expect(typeof snapshot.models.providers[0].oauthAuth.lastRefreshAt).toBe('number');
  });

  it('临期 codex provider 刷新并支持 refreshToken 轮换', async () => {
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm1',
      models: {
        providers: [
          {
            id: 'p1',
            apiKey: 'old',
            codexAuth: {
              accessToken: 'old',
              refreshToken: 'rt1',
              expiresAt: Date.now() + 60_000,
            },
          },
        ],
        entries: [{ id: 'm1', providerId: 'p1' }],
      },
    });
    const fetchMock = mockFetchResponse({
      access_token: 'new',
      refresh_token: 'rt2',
      expires_in: 3600,
    });
    (global as { fetch?: unknown }).fetch = fetchMock;

    await ensureFreshIdeProviderToken('m1');

    const snapshot = mockStoreData.get(SETTINGS_KEY) as {
      models: { providers: Array<{ apiKey: string; codexAuth: Record<string, unknown> }> };
    };
    expect(snapshot.models.providers[0].apiKey).toBe('new');
    expect(snapshot.models.providers[0].codexAuth.refreshToken).toBe('rt2');
  });

  it('新鲜 token 不触发刷新', async () => {
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm1',
      models: {
        providers: [
          {
            id: 'p1',
            apiKey: 'fresh',
            oauthAuth: {
              provider: 'claude',
              accessToken: 'fresh',
              refreshToken: 'rt1',
              // info claude 续期窗口为 5 分钟，用 24h 后过期验证「新鲜」
              expiresAt: Date.now() + 24 * 3_600_000,
            },
          },
        ],
        entries: [{ id: 'm1', providerId: 'p1' }],
      },
    });
    const fetchMock = mockFetchResponse({ access_token: 'x', expires_in: 3600 });
    (global as { fetch?: unknown }).fetch = fetchMock;

    await ensureFreshIdeProviderToken('m1');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('临期窗口按通道分级（claude 5min 内触发，antigravity 5min 外不触发）', async () => {
    // info claude：2 分钟后过期 → 5min 续期窗口内应刷新
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm1',
      models: {
        providers: [
          {
            id: 'p1',
            apiKey: 'old',
            oauthAuth: {
              provider: 'claude',
              accessToken: 'old',
              refreshToken: 'rt1',
              expiresAt: Date.now() + 2 * 60_000,
            },
          },
        ],
        entries: [{ id: 'm1', providerId: 'p1' }],
      },
    });
    const fetchMock = mockFetchResponse({ access_token: 'new', expires_in: 3600 });
    (global as { fetch?: unknown }).fetch = fetchMock;

    await ensureFreshIdeProviderToken('m1');
    expect(fetchMock).toHaveBeenCalled();

    // info antigravity：2 小时后过期 → 5min lead 外不刷新
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm2',
      models: {
        providers: [
          {
            id: 'p2',
            apiKey: 'old',
            oauthAuth: {
              provider: 'antigravity',
              accessToken: 'old',
              refreshToken: 'rt2',
              expiresAt: Date.now() + 2 * 3_600_000,
            },
          },
        ],
        entries: [{ id: 'm2', providerId: 'p2' }],
      },
    });
    fetchMock.mockClear();
    await ensureFreshIdeProviderToken('m2');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('非 OAuth provider 为 no-op', async () => {
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm1',
      models: {
        providers: [{ id: 'p1', apiKey: 'sk-manual' }],
        entries: [{ id: 'm1', providerId: 'p1' }],
      },
    });
    const fetchMock = mockFetchResponse({ access_token: 'x', expires_in: 3600 });
    (global as { fetch?: unknown }).fetch = fetchMock;

    await ensureFreshIdeProviderToken('m1');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('并发调用去重（仅一次刷新）', async () => {
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm1',
      models: {
        providers: [
          {
            id: 'p1',
            apiKey: 'old',
            oauthAuth: {
              provider: 'claude',
              accessToken: 'old',
              refreshToken: 'rt1',
              expiresAt: Date.now() + 60_000,
            },
          },
        ],
        entries: [{ id: 'm1', providerId: 'p1' }],
      },
    });
    let release!: (v: unknown) => void;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const fetchMock = jest.fn().mockImplementation(async () => {
      await gate;
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'new', expires_in: 3600 }),
      };
    });
    (global as { fetch?: unknown }).fetch = fetchMock;

    const p1 = ensureFreshIdeProviderToken('m1');
    const p2 = ensureFreshIdeProviderToken('m1');
    release(undefined);
    await Promise.all([p1, p2]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('刷新失败不抛错且保留旧凭证', async () => {
    mockStoreData.set(SETTINGS_KEY, {
      defaultModel: 'm1',
      models: {
        providers: [
          {
            id: 'p1',
            apiKey: 'old',
            oauthAuth: {
              provider: 'claude',
              accessToken: 'old',
              refreshToken: 'rt1',
              expiresAt: Date.now() + 60_000,
            },
          },
        ],
        entries: [{ id: 'm1', providerId: 'p1' }],
      },
    });
    (global as { fetch?: unknown }).fetch = jest
      .fn()
      .mockRejectedValue(new Error('network down'));

    await expect(ensureFreshIdeProviderToken('m1')).resolves.toBeUndefined();

    const snapshot = mockStoreData.get(SETTINGS_KEY) as {
      models: { providers: Array<{ apiKey: string }> };
    };
    expect(snapshot.models.providers[0].apiKey).toBe('old');
  });
});

// info 构造非 2xx 响应（携带 RFC 6749 错误体）
function mockFetchError(payload: Record<string, unknown>, status: number): jest.Mock {
  return jest.fn().mockResolvedValue({
    ok: false,
    status,
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  }) as unknown as jest.Mock;
}

// info 注入单个 claude oauth provider 到设置存储
function seedClaudeProvider(oauthAuth: Record<string, unknown>): void {
  mockStoreData.set(SETTINGS_KEY, {
    defaultModel: 'm1',
    models: {
      providers: [{ id: 'p1', apiKey: 'old', oauthAuth: { provider: 'claude', ...oauthAuth } }],
      entries: [{ id: 'm1', providerId: 'p1' }],
    },
  });
}

// info 读取写回后的 provider oauthAuth
function readOauthAuth(): Record<string, unknown> {
  const snapshot = mockStoreData.get(SETTINGS_KEY) as {
    models: { providers: Array<{ apiKey: string; oauthAuth: Record<string, unknown> }> };
  };
  return snapshot.models.providers[0].oauthAuth;
}

// info 读取写回后的 provider apiKey
function readApiKey(): string {
  const snapshot = mockStoreData.get(SETTINGS_KEY) as {
    models: { providers: Array<{ apiKey: string }> };
  };
  return snapshot.models.providers[0].apiKey;
}

describe('Claude refresh 新协议', () => {
  it('发送 Accept/axios UA 头、六项 scope 与 organization_id', async () => {
    const fetchMock = mockFetchResponse({ access_token: 'a', expires_in: 3600 });
    await refreshClaudeToken('rt1', fetchMock as unknown as typeof fetch, {
      organizationId: 'org-1',
    });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Accept).toBe('application/json, text/plain, */*');
    expect(headers['User-Agent']).toMatch(/^axios\//);
    expect(headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(init.body)) as Record<string, string>;
    expect(body.scope).toBe(
      'user:profile user:inference user:sessions:claude_code user:mcp_servers user:file_upload user:plugins',
    );
    expect(body.organization_id).toBe('org-1');
  });

  it('400 invalid_scope 去 scope 重试一次（第二笔无 scope 字段）', async () => {
    const bodies: Array<Record<string, string>> = [];
    const fetchMock = jest.fn().mockImplementation(async (_input: unknown, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, string>);
      if (bodies.length === 1) {
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({ error: 'invalid_scope' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'a2', expires_in: 3600 }),
      };
    });
    const result = await refreshClaudeToken('rt1', fetchMock as unknown as typeof fetch);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toHaveProperty('scope');
    expect(bodies[1]).not.toHaveProperty('scope');
    expect(result.accessToken).toBe('a2');
  });

  it('refresh_token_expires_in 映射为 refreshExpiresAtMs', async () => {
    const fetchMock = mockFetchResponse({
      access_token: 'a',
      expires_in: 3600,
      refresh_token_expires_in: 86400,
    });
    const before = Date.now();
    const result = await refreshClaudeToken('rt1', fetchMock as unknown as typeof fetch);
    expect(result.refreshExpiresAtMs).toBeGreaterThanOrEqual(before + 86_400_000);
  });

  it('invalid_grant 判死，account_on_hold 不判死，401 invalid_client 不判死', async () => {
    const cases = [
      { status: 400, body: { error: 'invalid_grant', error_description: 'expired' }, dead: true },
      { status: 400, body: { error: 'invalid_grant', error_description: 'account_on_hold' }, dead: false },
      { status: 401, body: { error: 'invalid_client' }, dead: false },
    ];
    for (const item of cases) {
      const fetchMock = mockFetchError(item.body, item.status);
      const error = await refreshClaudeToken('rt1', fetchMock as unknown as typeof fetch).catch(
        (err: unknown) => err,
      );
      expect(error).toBeInstanceOf(ProviderTokenRefreshError);
      expect((error as ProviderTokenRefreshError).definitive).toBe(item.dead);
    }
  });

  it('403 revoked 与 org 拒绝互相区分', async () => {
    const revoked = await refreshClaudeToken(
      'rt1',
      mockFetchError({ error: 'invalid_token', error_description: 'OAuth token has been revoked' }, 403) as unknown as typeof fetch,
    ).catch((err: unknown) => err);
    expect((revoked as ProviderTokenRefreshError).revoked).toBe(true);
    expect((revoked as ProviderTokenRefreshError).orgPolicyBlocked).toBe(false);

    const org = await refreshClaudeToken(
      'rt1',
      mockFetchError({ error: 'access_denied', error_description: 'oauth_not_allowed_for_organization' }, 403) as unknown as typeof fetch,
    ).catch((err: unknown) => err);
    expect((org as ProviderTokenRefreshError).orgPolicyBlocked).toBe(true);
    expect((org as ProviderTokenRefreshError).revoked).toBe(false);
  });
});

describe('mergeRefreshExpiresAt', () => {
  it('登录未声明到期时刷新不新造', () => {
    expect(mergeRefreshExpiresAt(undefined, 500)).toBeUndefined();
  });

  it('仅允许缩短', () => {
    expect(mergeRefreshExpiresAt(1000, 2000)).toBe(1000);
    expect(mergeRefreshExpiresAt(1000, 500)).toBe(500);
    expect(mergeRefreshExpiresAt(1000, undefined)).toBe(1000);
  });
});

describe('刷新失败 block 生命周期', () => {
  it('dead-grant 软禁用凭据并清空 apiKey', async () => {
    seedClaudeProvider({
      accessToken: 'old',
      refreshToken: 'rt1',
      expiresAt: Date.now() + 60_000,
    });
    (global as { fetch?: unknown }).fetch = mockFetchError(
      { error: 'invalid_grant', error_description: 'expired' },
      400,
    );
    await ensureFreshIdeProviderToken('m1');
    expect(readApiKey()).toBe('');
    expect(readOauthAuth().disabled).toBe(true);
    expect(readOauthAuth().refreshToken).toBe('');
  });

  it('瞬时失败 5 分钟退避，退避期内不再请求且保留旧凭据', async () => {
    seedClaudeProvider({
      accessToken: 'old',
      refreshToken: 'rt1',
      expiresAt: Date.now() + 60_000,
    });
    const fetchMock = jest.fn().mockRejectedValue(new Error('fetch failed'));
    (global as { fetch?: unknown }).fetch = fetchMock;
    await ensureFreshIdeProviderToken('m1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readApiKey()).toBe('old');
    expect(typeof readOauthAuth().refreshBackoffUntil).toBe('number');
    expect(Number(readOauthAuth().refreshBackoffUntil)).toBeGreaterThan(Date.now());

    await ensureFreshIdeProviderToken('m1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('org 拒绝 7 天隔离且保留凭据', async () => {
    seedClaudeProvider({
      accessToken: 'old',
      refreshToken: 'rt1',
      expiresAt: Date.now() + 60_000,
    });
    (global as { fetch?: unknown }).fetch = mockFetchError(
      { error: 'access_denied', error_description: 'oauth_not_allowed_for_organization' },
      403,
    );
    const before = Date.now();
    await ensureFreshIdeProviderToken('m1');
    const until = Number(readOauthAuth().orgPolicyBlockUntil);
    expect(until).toBeGreaterThanOrEqual(before + 7 * 24 * 60 * 60 * 1000 - 1000);
    expect(readOauthAuth().refreshToken).toBe('rt1');
  });

  it('403 revoked 清除被拒 access 并保留 refresh（auth-recovery）', async () => {
    seedClaudeProvider({
      accessToken: 'old',
      refreshToken: 'rt1',
      expiresAt: Date.now() + 60_000,
    });
    (global as { fetch?: unknown }).fetch = mockFetchError(
      { error: 'invalid_token', error_description: 'OAuth token has been revoked' },
      403,
    );
    await ensureFreshIdeProviderToken('m1');
    expect(readApiKey()).toBe('');
    expect(readOauthAuth().refreshToken).toBe('rt1');
    expect(Number(readOauthAuth().expiresAt)).toBeLessThan(Date.now());
  });

  it('刷新成功写回 refreshExpires 仅缩短', async () => {
    const storedExpiry = Date.now() + 100 * 24 * 60 * 60 * 1000;
    seedClaudeProvider({
      accessToken: 'old',
      refreshToken: 'rt1',
      expiresAt: Date.now() + 60_000,
      refreshExpiresAtMs: storedExpiry,
    });
    (global as { fetch?: unknown }).fetch = mockFetchResponse({
      access_token: 'new',
      expires_in: 3600,
      refresh_token_expires_in: 30 * 24 * 60 * 60,
    });
    await ensureFreshIdeProviderToken('m1');
    expect(readOauthAuth().accessToken).toBe('new');
    const written = Number(readOauthAuth().refreshExpiresAtMs);
    expect(written).toBeLessThan(storedExpiry);
  });
});
