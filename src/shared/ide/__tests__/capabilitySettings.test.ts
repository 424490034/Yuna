import {
  DEFAULT_CAPABILITY_SETTINGS,
  isExternalBrowserEngine,
  normalizeBrowserEngineMode,
  normalizeCapabilitySettings,
  normalizeExternalBrowserMode,
  normalizeRelayBrowserPreference,
} from '../capabilitySettings';
import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../capabilityPhase7Settings';

describe('capabilitySettings', () => {
  it('缺省输入回落内置引擎与常用资料目录', () => {
    expect(normalizeCapabilitySettings(undefined)).toEqual(DEFAULT_CAPABILITY_SETTINGS);
    expect(normalizeCapabilitySettings(null)).toEqual(DEFAULT_CAPABILITY_SETTINGS);
    expect(normalizeCapabilitySettings([])).toEqual(DEFAULT_CAPABILITY_SETTINGS);
    expect(normalizeCapabilitySettings('x')).toEqual(DEFAULT_CAPABILITY_SETTINGS);
    expect(DEFAULT_CAPABILITY_SETTINGS.browserEngine).toBe('builtin');
    expect(DEFAULT_CAPABILITY_SETTINGS.useDedicatedProfile).toBe(false);
  });

  it('浏览器引擎旧字段归一化保持兼容', () => {
    expect(normalizeBrowserEngineMode('external')).toBe('external');
    expect(normalizeBrowserEngineMode('builtin')).toBe('builtin');
    expect(normalizeBrowserEngineMode('remote')).toBe('builtin');
    expect(normalizeBrowserEngineMode(undefined)).toBe('builtin');
  });

  it('已下线的旧电脑操作开关不再出现在归一化结果中', () => {
    const result = normalizeCapabilitySettings({ computerEnabled: true }) as unknown as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(result, 'computerEnabled')).toBe(false);
  });

  it('外置浏览器登录态模式归一化', () => {
    expect(normalizeExternalBrowserMode('auto')).toBe('auto');
    expect(normalizeExternalBrowserMode('dedicated')).toBe('dedicated');
    expect(normalizeExternalBrowserMode('remote')).toBe('auto');
    expect(normalizeExternalBrowserMode(undefined)).toBe('auto');
  });

  it('设置迁移保留用户选择的浏览器引擎并迁移专用目录开关', () => {
    const result = normalizeCapabilitySettings({
      browserEngine: 'builtin',
      externalBrowserMode: 'dedicated',
      relayBrowser: 'edge',
      computerEnabled: true,
    });
    expect(result).toEqual({
      browserEngine: 'builtin',
      externalBrowserMode: 'dedicated',
      relayBrowser: 'edge',
      useDedicatedProfile: true,
      phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    });
  });

  it('显式选择外置浏览器时归一化后保持外置引擎', () => {
    expect(
      normalizeCapabilitySettings({ browserEngine: 'external' }).browserEngine,
    ).toBe('external');
    expect(
      normalizeCapabilitySettings({ browserEngine: 'builtin' }).browserEngine,
    ).toBe('builtin');
  });

  it('新的专用目录开关优先于旧登录态字段', () => {
    const result = normalizeCapabilitySettings({
      externalBrowserMode: 'dedicated',
      useDedicatedProfile: false,
      relayBrowser: 'helium',
    });
    expect(result.externalBrowserMode).toBe('auto');
    expect(result.useDedicatedProfile).toBe(false);
    expect(result.relayBrowser).toBe('helium');
  });

  it('中继目标浏览器偏好归一化', () => {
    expect(normalizeRelayBrowserPreference('helium')).toBe('helium');
    expect(normalizeRelayBrowserPreference('chrome')).toBe('chrome');
    expect(normalizeRelayBrowserPreference('auto')).toBe('auto');
    expect(normalizeRelayBrowserPreference('firefox')).toBe('auto');
    expect(normalizeRelayBrowserPreference(undefined)).toBe('auto');
    expect(
      normalizeCapabilitySettings({ relayBrowser: 'helium' }).relayBrowser,
    ).toBe('helium');
  });

  it('外置引擎判定兼容旧调用方', () => {
    expect(isExternalBrowserEngine('external')).toBe(true);
    expect(isExternalBrowserEngine('builtin')).toBe(false);
  });
});
