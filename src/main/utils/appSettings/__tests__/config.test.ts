import {
  DEFAULT_APP_SETTINGS,
  normalizeAppSettingsPatch,
  readAppSettings,
  toConfigPatch,
  type AppSettingsConfigReader,
  type AppSettingsSnapshot,
} from '../config';

/** 构建设置读取器 */
const createReader = (
  settings?: Partial<AppSettingsSnapshot>,
): AppSettingsConfigReader => {
  const record = toConfigPatch({ ...DEFAULT_APP_SETTINGS, ...settings });
  return {
    getUserConfig: <T,>(key?: string, defaultValue?: T): T => {
      const value = key ? record[key] : undefined;
      return (value === undefined ? defaultValue : value) as T;
    },
  };
};

describe('应用设置配置', () => {
  it('缺失配置时返回默认值', () => {
    const settings = readAppSettings(createReader());
    expect(settings).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('非法值与合法值按规则归一化', () => {
    const record: Record<string, unknown> = {
      'open-at-login': true,
      'start-minimized': 'yes',
      'close-action': 'unknown',
      'confirm-before-exit': false,
      'hardware-acceleration': true,
      'tray-theme': 'dark',
      'tray-speedometer': true,
      'show-progress-bar': false,
    };
    const reader: AppSettingsConfigReader = {
      getUserConfig: <T,>(key?: string, defaultValue?: T): T =>
        (key ? record[key] : defaultValue) as T,
    };

    expect(readAppSettings(reader)).toEqual({
      openAtLogin: true,
      startMinimized: DEFAULT_APP_SETTINGS.startMinimized,
      closeAction: DEFAULT_APP_SETTINGS.closeAction,
      confirmBeforeExit: false,
      hardwareAcceleration: true,
      trayTheme: 'dark',
      traySpeedometer: true,
      showProgressBar: false,
    });
  });

  it('保存补丁严格校验字段类型', () => {
    expect(
      normalizeAppSettingsPatch({
        openAtLogin: true,
        closeAction: 'tray',
        trayTheme: 'light',
      }),
    ).toEqual({ openAtLogin: true, closeAction: 'tray', trayTheme: 'light' });

    expect(() => normalizeAppSettingsPatch({ openAtLogin: 'yes' })).toThrow(
      '布尔值',
    );
    expect(() =>
      normalizeAppSettingsPatch({ closeAction: 'hide' }),
    ).toThrow('closeAction');
    expect(() => normalizeAppSettingsPatch({ trayTheme: 'blue' })).toThrow(
      'trayTheme',
    );
    expect(() => normalizeAppSettingsPatch({})).toThrow('没有可保存');
  });

  it('配置补丁覆盖全部宿主设置键', () => {
    expect(Object.keys(toConfigPatch(DEFAULT_APP_SETTINGS))).toEqual([
      'open-at-login',
      'start-minimized',
      'close-action',
      'confirm-before-exit',
      'hardware-acceleration',
      'tray-theme',
      'tray-speedometer',
      'show-progress-bar',
    ]);
  });
});
