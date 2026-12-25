/**
 * 自动更新设置纯逻辑测试：解析、默认值、启动检查条件与差分开关映射。
 */
import {
  DEFAULT_AUTO_UPDATE_SETTINGS,
  parseAutoUpdateSettings,
  resolveDisableDifferentialDownload,
  shouldRunStartupAutoCheck,
} from '../autoUpdateSettingsCore';

describe('autoUpdateSettingsCore', () => {
  it('缺少 autoUpdate 域时回落默认设置', () => {
    expect(parseAutoUpdateSettings(undefined)).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings(null)).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings({})).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings({ autoUpdate: 'invalid' })).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings([])).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
  });

  it('仅显式 false 才关闭启用与差分', () => {
    expect(parseAutoUpdateSettings({ autoUpdate: { enabled: false } })).toEqual({
      enabled: false,
      allowDifferential: true,
    });
    expect(parseAutoUpdateSettings({ autoUpdate: { allowDifferential: false } })).toEqual({
      enabled: true,
      allowDifferential: false,
    });
    expect(parseAutoUpdateSettings({ autoUpdate: { enabled: false, allowDifferential: false } })).toEqual({
      enabled: false,
      allowDifferential: false,
    });
    expect(parseAutoUpdateSettings({ autoUpdate: { enabled: 'false', allowDifferential: 0 } })).toEqual({
      enabled: true,
      allowDifferential: true,
    });
  });

  it('启动自动检查仅已打包且启用时执行', () => {
    expect(
      shouldRunStartupAutoCheck({ settings: { enabled: true, allowDifferential: true }, isPackaged: true }),
    ).toBe(true);
    expect(
      shouldRunStartupAutoCheck({ settings: { enabled: false, allowDifferential: true }, isPackaged: true }),
    ).toBe(false);
    expect(
      shouldRunStartupAutoCheck({ settings: { enabled: true, allowDifferential: true }, isPackaged: false }),
    ).toBe(false);
  });

  it('关闭允许差分映射为禁用差分下载', () => {
    expect(resolveDisableDifferentialDownload({ enabled: true, allowDifferential: false })).toBe(true);
    expect(resolveDisableDifferentialDownload({ enabled: true, allowDifferential: true })).toBe(false);
  });
});
