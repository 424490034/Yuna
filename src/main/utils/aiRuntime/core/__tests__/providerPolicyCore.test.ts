/**
 * @jest-environment node
 */
// info provider 级策略读取与断言单元测试
// info 覆盖：策略归一化、停用断言、别名命中、登录风险确认断言

// info mock IDE 设置 store（避免 electron-store 依赖链加载）
const mockStore = {
  get: jest.fn(),
};

// info mock 存储模块
jest.mock('../../ide/chat/ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: jest.fn(() => mockStore),
}));

// info mock 存储键常量
jest.mock('../../../../consts', () => ({
  StoreStorageKey: { IdeYunaSettingsStore: 'ide-yuna-settings-test-key' },
}));

import {
  assertProviderEnabled,
  assertProviderLoginConfirmed,
  ProviderDisabledError,
  ProviderLoginWarningRequiredError,
  getProviderLoginWarning,
  isProviderEnabled,
  normalizeProviderPolicies,
  resolveProviderPolicy,
} from '../providerPolicyCore';

// info 构造带策略的设置快照
const snapshotWith = (providerPolicies: unknown) => ({ providerPolicies });

beforeEach(() => {
  jest.clearAllMocks();
});

// info 策略归一化
describe('normalizeProviderPolicies', () => {
  it('保留合法条目并剥离空白', () => {
    const normalized = normalizeProviderPolicies({
      'prov-a': { disabledReason: '  维护中  ', loginWarning: ' 风险提示 ' },
    });
    expect(normalized).toEqual({
      'prov-a': { disabledReason: '维护中', loginWarning: '风险提示' },
    });
  });

  it('空串与非字符串字段视为未设置', () => {
    const normalized = normalizeProviderPolicies({
      'prov-a': { disabledReason: '   ', loginWarning: 123 },
      'prov-b': { disabledReason: '不可用' },
    });
    expect(normalized).toEqual({ 'prov-b': { disabledReason: '不可用' } });
  });

  it('非法形状返回空对象', () => {
    expect(normalizeProviderPolicies(undefined)).toEqual({});
    expect(normalizeProviderPolicies(null)).toEqual({});
    expect(normalizeProviderPolicies([])).toEqual({});
    expect(normalizeProviderPolicies({ 'prov-a': 'oops' })).toEqual({});
    expect(normalizeProviderPolicies({ 'prov-a': null })).toEqual({});
  });
});

// info 策略读取
describe('resolveProviderPolicy', () => {
  it('按 provider id 读取停用原因', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'prov-a': { disabledReason: '维护中' } }));
    expect(resolveProviderPolicy('prov-a')).toEqual({ disabledReason: '维护中' });
  });

  it('主 id 未命中时按别名顺序读取', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'vendor-a': { disabledReason: '厂商停用' } }));
    expect(resolveProviderPolicy('prov-a', ['vendor-a'])).toEqual({ disabledReason: '厂商停用' });
  });

  it('无匹配或 store 异常时返回 undefined', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'prov-b': { disabledReason: 'x' } }));
    expect(resolveProviderPolicy('prov-a')).toBeUndefined();

    mockStore.get.mockImplementation(() => {
      throw new Error('store unavailable');
    });
    expect(resolveProviderPolicy('prov-a')).toBeUndefined();
  });
});

// info 停用断言
describe('assertProviderEnabled', () => {
  it('已停用时报可读原因错误并携带稳定 code 与 reason', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'prov-a': { disabledReason: '服务维护中' } }));
    expect(() => assertProviderEnabled('prov-a')).toThrow(ProviderDisabledError);
    try {
      assertProviderEnabled('prov-a');
    } catch (error) {
      const err = error as ProviderDisabledError;
      expect(err.code).toBe('PROVIDER_DISABLED');
      expect(err.reason).toBe('服务维护中');
      expect(err.providerId).toBe('prov-a');
      expect(err.message).toContain('服务维护中');
    }
  });

  it('未配置策略或仅配置登录风险时放行', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'prov-a': { loginWarning: '风险' } }));
    expect(() => assertProviderEnabled('prov-a')).not.toThrow();
    expect(isProviderEnabled('prov-a')).toBe(true);
  });

  it('别名命中停用时同样拦截', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'vendor-a': { disabledReason: '厂商停用' } }));
    expect(() => assertProviderEnabled('prov-a', ['vendor-a'])).toThrow(ProviderDisabledError);
  });
});

// info 登录风险
describe('登录风险确认', () => {
  it('读取登录风险文案', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'prov-a': { loginWarning: '可能导致账号封禁' } }));
    expect(getProviderLoginWarning('prov-a')).toBe('可能导致账号封禁');
    expect(getProviderLoginWarning('prov-b')).toBeUndefined();
  });

  it('未确认时抛出可读错误，已确认时放行', () => {
    mockStore.get.mockReturnValue(snapshotWith({ 'prov-a': { loginWarning: '可能导致账号封禁' } }));
    expect(() =>
      assertProviderLoginConfirmed({ providerId: 'prov-a', confirmed: false }),
    ).toThrow(ProviderLoginWarningRequiredError);

    try {
      assertProviderLoginConfirmed({ providerId: 'prov-a', confirmed: false });
    } catch (error) {
      const err = error as ProviderLoginWarningRequiredError;
      expect(err.code).toBe('PROVIDER_LOGIN_WARNING_UNCONFIRMED');
      expect(err.warning).toBe('可能导致账号封禁');
      expect(err.message).toContain('可能导致账号封禁');
    }

    expect(() =>
      assertProviderLoginConfirmed({ providerId: 'prov-a', confirmed: true }),
    ).not.toThrow();
  });

  it('未配置登录风险时无需确认', () => {
    mockStore.get.mockReturnValue(snapshotWith({}));
    expect(() =>
      assertProviderLoginConfirmed({ providerId: 'prov-a', confirmed: false }),
    ).not.toThrow();
  });
});
