/**
 * feishuRpc 测试 — ensureFreshUserToken 静默续签（no-op / 续签写回 / 失败兜底）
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

    // info electron-store 全量读写 API：openclawControl 单例 import 期经 getAllSettings 访问
    constructor() {
      Object.defineProperty(this, 'store', {
        get: () => Object.fromEntries(mockStoreData),
        set: (value: Record<string, unknown>) => {
          mockStoreData.clear();
          for (const [k, v] of Object.entries(value)) {
            mockStoreData.set(k, v);
          }
        },
      });
    }
  },
}));

// info 隔离窗口广播模块：yunaAppWindow 依赖 electron 运行时与全量 main.ts，
// info 单测仅验证 feishu 续签逻辑，主题广播副作用直接置空
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaUiSettings: jest.fn(),
}));

jest.mock('electron', () => ({
  shell: { openExternal: jest.fn().mockResolvedValue(undefined) },
  dialog: { showOpenDialog: jest.fn() },
  app: { getPath: jest.fn().mockReturnValue('/tmp') },
}));

import feishuRpcHandler from '../feishuRpc';

const SETTINGS_KEY = 'IDE_YUNA_SETTINGS_STORE';

/** 构造 RPC 入参（LogicFuncProps 最小形状） */
function makeProps(body: Record<string, unknown>): Parameters<typeof feishuRpcHandler>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof feishuRpcHandler>[0];
}

/** 播种一个飞书 integration */
function seedIntegration(expiresAt: number, refreshToken = 'urt1'): void {
  mockStoreData.set(SETTINGS_KEY, {
    bots: {
      integrations: [
        {
          id: 'bot1',
          platform: 'feishu',
          feishu: {
            appId: 'cli_a',
            appSecret: 'sec',
            userAccessToken: 'uat1',
            userRefreshToken: refreshToken,
            userAccessTokenExpiresAt: expiresAt,
          },
        },
      ],
    },
  });
}

/** 读取 integration 的 feishu 字段 */
function readFeishu(): Record<string, unknown> {
  const snapshot = mockStoreData.get(SETTINGS_KEY) as {
    bots: { integrations: Array<{ feishu: Record<string, unknown> }> };
  };
  return snapshot.bots.integrations[0].feishu;
}

beforeEach(() => {
  mockStoreData.clear();
  (global as { fetch?: unknown }).fetch = undefined;
});

describe('feishu:ensureFreshUserToken', () => {
  it('临期触发续签并写回 store（refresh_token 轮换）', async () => {
    seedIntegration(Date.now() + 30_000);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 0, access_token: 'uat2', refresh_token: 'urt2', expires_in: 7200 }),
    });
    (global as { fetch?: unknown }).fetch = fetchMock;

    const resp = await feishuRpcHandler(makeProps({ action: 'feishu:ensureFreshUserToken', integrationId: 'bot1' }));

    expect(resp.ok).toBe(true);
    expect(resp.refreshed).toBe(true);
    const feishu = readFeishu();
    expect(feishu.userAccessToken).toBe('uat2');
    expect(feishu.userRefreshToken).toBe('urt2');
    expect(feishu.userAccessTokenExpiresAt).toBeGreaterThan(Date.now());
  });

  it('新鲜 token 为 no-op（不发起请求）', async () => {
    seedIntegration(Date.now() + 3_600_000);
    const fetchMock = jest.fn();
    (global as { fetch?: unknown }).fetch = fetchMock;

    const resp = await feishuRpcHandler(makeProps({ action: 'feishu:ensureFreshUserToken', integrationId: 'bot1' }));

    expect(resp.ok).toBe(true);
    expect(resp.refreshed).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readFeishu().userAccessToken).toBe('uat1');
  });

  it('缺 refresh token 为 no-op', async () => {
    seedIntegration(Date.now() + 30_000, '');
    const fetchMock = jest.fn();
    (global as { fetch?: unknown }).fetch = fetchMock;

    const resp = await feishuRpcHandler(makeProps({ action: 'feishu:ensureFreshUserToken', integrationId: 'bot1' }));

    expect(resp.refreshed).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('续签失败返回 refreshed=false 且保留旧凭证', async () => {
    seedIntegration(Date.now() + 30_000);
    (global as { fetch?: unknown }).fetch = jest.fn().mockRejectedValue(new Error('network down'));

    const resp = await feishuRpcHandler(makeProps({ action: 'feishu:ensureFreshUserToken', integrationId: 'bot1' }));

    expect(resp.ok).toBe(true);
    expect(resp.refreshed).toBe(false);
    expect(typeof resp.error).toBe('string');
    expect(readFeishu().userAccessToken).toBe('uat1');
  });

  it('integration 不存在返回错误', async () => {
    mockStoreData.set(SETTINGS_KEY, { bots: { integrations: [] } });
    const resp = await feishuRpcHandler(makeProps({ action: 'feishu:ensureFreshUserToken', integrationId: 'ghost' }));
    expect(resp.ok).toBe(false);
    expect(resp.error).toBe('integration-not-found');
  });
});
