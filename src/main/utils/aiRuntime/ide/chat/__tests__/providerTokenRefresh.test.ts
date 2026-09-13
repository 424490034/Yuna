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
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import {
  isTokenExpiring,
  refreshAntigravityToken,
  refreshClaudeToken,
  refreshCodexToken,
} from '../providerTokenRefreshCore';
import { ensureFreshIdeProviderToken } from '../providerTokenRefreshService';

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
              // info claude lead 为 4 小时（对齐 Async refreshLeadMs），用 24h 后过期验证「新鲜」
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

  it('临期窗口按通道分级（claude 4h lead 内触发，antigravity 5min 外不触发）', async () => {
    // info claude：2 小时后过期 → 4h lead 内应刷新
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
              expiresAt: Date.now() + 2 * 3_600_000,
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
