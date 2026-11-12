/**
 * @jest-environment node
 */
// info provider 登录策略门单元测试
// info 覆盖：停用拦截、登录风险未确认拦截、确认后放行

// info mock IDE 设置 store（避免 electron-store 依赖链加载）
const mockStore = {
  get: jest.fn(),
};

jest.mock('../../../../aiRuntime/ide/chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: jest.fn(() => mockStore),
}));

jest.mock('../../../../../consts', () => ({
  StoreStorageKey: { IdeYunaSettingsStore: 'ide-yuna-settings-test-key' },
}));

import { guardProviderLogin } from '../providerLoginPolicyGate';

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.get.mockReturnValue({});
});

describe('guardProviderLogin', () => {
  it('provider 停用时返回停用错误且不放行', () => {
    mockStore.get.mockReturnValue({
      providerPolicies: { codex: { disabledReason: '服务维护中' } },
    });

    const result = guardProviderLogin({ providerId: 'codex', confirmed: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('PROVIDER_DISABLED');
      expect(result.message).toContain('服务维护中');
    }
  });

  it('配置登录风险且未确认时返回风险文案', () => {
    mockStore.get.mockReturnValue({
      providerPolicies: { codex: { loginWarning: '可能导致账号封禁' } },
    });

    const result = guardProviderLogin({ providerId: 'codex', confirmed: false });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('PROVIDER_LOGIN_WARNING_UNCONFIRMED');
      expect(result.loginWarning).toBe('可能导致账号封禁');
      expect(result.message).toContain('可能导致账号封禁');
    }
  });

  it('已确认或无风险时放行', () => {
    mockStore.get.mockReturnValue({
      providerPolicies: { codex: { loginWarning: '可能导致账号封禁' } },
    });
    expect(guardProviderLogin({ providerId: 'codex', confirmed: true }).ok).toBe(true);

    mockStore.get.mockReturnValue({});
    expect(guardProviderLogin({ providerId: 'codex', confirmed: false }).ok).toBe(true);
  });

  it('别名命中停用策略时同样拦截', () => {
    mockStore.get.mockReturnValue({
      providerPolicies: { 'codex-account': { disabledReason: '账户已停用' } },
    });
    const result = guardProviderLogin({
      providerId: 'codex',
      aliases: ['codex-account'],
      confirmed: true,
    });
    expect(result.ok).toBe(false);
  });
});
