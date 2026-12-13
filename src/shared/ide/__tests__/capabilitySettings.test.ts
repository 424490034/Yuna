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
  it('缺省输入回落默认值', () => {
    expect(normalizeCapabilitySettings(undefined)).toEqual(DEFAULT_CAPABILITY_SETTINGS);
    expect(normalizeCapabilitySettings(null)).toEqual(DEFAULT_CAPABILITY_SETTINGS);
    expect(normalizeCapabilitySettings([])).toEqual(DEFAULT_CAPABILITY_SETTINGS);
    expect(normalizeCapabilitySettings('x')).toEqual(DEFAULT_CAPABILITY_SETTINGS);
  });

  it('浏览器引擎模式非法值回落内置', () => {
    expect(normalizeBrowserEngineMode('external')).toBe('external');
    expect(normalizeBrowserEngineMode('builtin')).toBe('builtin');
    expect(normalizeBrowserEngineMode('remote')).toBe('builtin');
    expect(normalizeBrowserEngineMode(undefined)).toBe('builtin');
  });

  it('电脑操作开关仅接受显式 true', () => {
    expect(normalizeCapabilitySettings({ computerEnabled: true }).computerEnabled).toBe(true);
    expect(normalizeCapabilitySettings({ computerEnabled: 'true' }).computerEnabled).toBe(false);
    expect(normalizeCapabilitySettings({ computerEnabled: 1 }).computerEnabled).toBe(false);
    expect(normalizeCapabilitySettings({}).computerEnabled).toBe(false);
  });

  it('外置浏览器登录态模式归一化', () => {
    expect(normalizeExternalBrowserMode('auto')).toBe('auto');
    expect(normalizeExternalBrowserMode('dedicated')).toBe('dedicated');
    expect(normalizeExternalBrowserMode('remote')).toBe('auto');
    expect(normalizeExternalBrowserMode(undefined)).toBe('auto');
  });

  it('组合字段逐项归一化', () => {
    const result = normalizeCapabilitySettings({
      browserEngine: 'external',
      externalBrowserMode: 'dedicated',
      computerEnabled: true,
    });
    expect(result).toEqual({
      browserEngine: 'external',
      externalBrowserMode: 'dedicated',
      computerEnabled: true,
      relayBrowser: 'auto',
      phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS,
    });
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

  it('外置引擎判定', () => {
    expect(isExternalBrowserEngine('external')).toBe(true);
    expect(isExternalBrowserEngine('builtin')).toBe(false);
  });
});
