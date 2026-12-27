import {
  DEFAULT_CAPABILITY_SETTINGS,
  normalizeCapabilitySettings,
} from '../capabilitySettings';

describe('agent-chat 能力设置契约', () => {
  it('缺省与非法输入回落内置浏览器', () => {
    expect(DEFAULT_CAPABILITY_SETTINGS.browserEngine).toBe('builtin');
    expect(normalizeCapabilitySettings(undefined).browserEngine).toBe('builtin');
    expect(normalizeCapabilitySettings({ browserEngine: 'unknown' }).browserEngine).toBe('builtin');
  });

  it('保留用户显式选择的内置或外置浏览器', () => {
    expect(normalizeCapabilitySettings({ browserEngine: 'builtin' }).browserEngine).toBe('builtin');
    expect(normalizeCapabilitySettings({ browserEngine: 'external' }).browserEngine).toBe('external');
  });

  it('常用浏览器优先与专用资料目录策略保持原有语义', () => {
    const common = normalizeCapabilitySettings({
      browserEngine: 'external',
      externalBrowserMode: 'auto',
      relayBrowser: 'chrome',
    });
    expect(common).toMatchObject({
      browserEngine: 'external',
      externalBrowserMode: 'auto',
      useDedicatedProfile: false,
      relayBrowser: 'chrome',
    });
    const dedicated = normalizeCapabilitySettings({
      browserEngine: 'external',
      useDedicatedProfile: true,
    });
    expect(dedicated).toMatchObject({
      browserEngine: 'external',
      externalBrowserMode: 'dedicated',
      useDedicatedProfile: true,
    });
  });
});
