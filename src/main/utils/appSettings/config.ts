/**
 * 应用级设置定义
 * 统一宿主启动、关闭、托盘、任务栏与硬件加速配置的键名、默认值与校验
 */

/** 关闭按钮行为 */
export type CloseAction = 'tray' | 'quit';

/** 托盘图标主题 */
export type TrayTheme = 'auto' | 'light' | 'dark';

/** 应用级设置快照 */
export interface AppSettingsSnapshot {
  /** 开机自动启动 */
  openAtLogin: boolean;
  /** 启动时最小化 */
  startMinimized: boolean;
  /** 点击关闭按钮的行为 */
  closeAction: CloseAction;
  /** 退出前确认 */
  confirmBeforeExit: boolean;
  /** 启用硬件加速 */
  hardwareAcceleration: boolean;
  /** 托盘图标主题 */
  trayTheme: TrayTheme;
  /** 托盘显示实时速度 */
  traySpeedometer: boolean;
  /** 任务栏显示下载进度 */
  showProgressBar: boolean;
}

/** 设置读取接口，避免主进程模块间循环依赖 */
export interface AppSettingsConfigReader {
  /** 读取用户配置 */
  getUserConfig(key: string, defaultValue?: unknown): unknown;
}

/** 设置写入接口 */
export interface AppSettingsConfigStore extends AppSettingsConfigReader {
  /** 写入用户配置 */
  setUserConfig<T>(...args: [string, T] | [Partial<T>]): void;
}

/** 应用设置默认值 */
export const DEFAULT_APP_SETTINGS: AppSettingsSnapshot = {
  openAtLogin: false,
  startMinimized: false,
  closeAction: 'quit',
  confirmBeforeExit: false,
  hardwareAcceleration: true,
  trayTheme: 'auto',
  traySpeedometer: false,
  showProgressBar: true,
};

/** 开机启动注册参数，与托盘和配置同步共用 */
export const OPEN_AT_LOGIN_ARGS = ['--openAsHidden'];

/** 设置字段与配置文件键的映射 */
export const APP_SETTINGS_CONFIG_KEYS: Record<
  keyof AppSettingsSnapshot,
  string
> = {
  openAtLogin: 'open-at-login',
  startMinimized: 'start-minimized',
  closeAction: 'close-action',
  confirmBeforeExit: 'confirm-before-exit',
  hardwareAcceleration: 'hardware-acceleration',
  trayTheme: 'tray-theme',
  traySpeedometer: 'tray-speedometer',
  showProgressBar: 'show-progress-bar',
};

/** 校验关闭行为 */
export const isCloseAction = (value: unknown): value is CloseAction =>
  value === 'tray' || value === 'quit';

/** 校验托盘主题 */
export const isTrayTheme = (value: unknown): value is TrayTheme =>
  value === 'auto' || value === 'light' || value === 'dark';

/** 布尔值兜底 */
const readBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

/** 从配置存储读取设置快照 */
export const readAppSettings = (
  config: AppSettingsConfigReader,
): AppSettingsSnapshot => {
  const read = (key: keyof AppSettingsSnapshot): unknown =>
    config.getUserConfig(APP_SETTINGS_CONFIG_KEYS[key], undefined);

  const closeAction = read('closeAction');
  const trayTheme = read('trayTheme');

  return {
    openAtLogin: readBoolean(read('openAtLogin'), DEFAULT_APP_SETTINGS.openAtLogin),
    startMinimized: readBoolean(
      read('startMinimized'),
      DEFAULT_APP_SETTINGS.startMinimized,
    ),
    closeAction: isCloseAction(closeAction)
      ? closeAction
      : DEFAULT_APP_SETTINGS.closeAction,
    confirmBeforeExit: readBoolean(
      read('confirmBeforeExit'),
      DEFAULT_APP_SETTINGS.confirmBeforeExit,
    ),
    hardwareAcceleration: readBoolean(
      read('hardwareAcceleration'),
      DEFAULT_APP_SETTINGS.hardwareAcceleration,
    ),
    trayTheme: isTrayTheme(trayTheme)
      ? trayTheme
      : DEFAULT_APP_SETTINGS.trayTheme,
    traySpeedometer: readBoolean(
      read('traySpeedometer'),
      DEFAULT_APP_SETTINGS.traySpeedometer,
    ),
    showProgressBar: readBoolean(
      read('showProgressBar'),
      DEFAULT_APP_SETTINGS.showProgressBar,
    ),
  };
};

/** 将设置快照转换为配置文件键值 */
export const toConfigPatch = (
  settings: AppSettingsSnapshot,
): Record<string, unknown> => ({
  'open-at-login': settings.openAtLogin,
  'start-minimized': settings.startMinimized,
  'close-action': settings.closeAction,
  'confirm-before-exit': settings.confirmBeforeExit,
  'hardware-acceleration': settings.hardwareAcceleration,
  'tray-theme': settings.trayTheme,
  'tray-speedometer': settings.traySpeedometer,
  'show-progress-bar': settings.showProgressBar,
});

/** 严格校验并归一化保存补丁，非法值直接拒绝 */
export const normalizeAppSettingsPatch = (
  input: unknown,
): Partial<AppSettingsSnapshot> => {
  if (!input || typeof input !== 'object') {
    throw new Error('应用设置参数无效');
  }

  const source = input as Record<string, unknown>;
  const patch: Partial<AppSettingsSnapshot> = {};

  type BooleanSettingKey =
    | 'openAtLogin'
    | 'startMinimized'
    | 'confirmBeforeExit'
    | 'hardwareAcceleration'
    | 'traySpeedometer'
    | 'showProgressBar';

  const booleanKeys: BooleanSettingKey[] = [
    'openAtLogin',
    'startMinimized',
    'confirmBeforeExit',
    'hardwareAcceleration',
    'traySpeedometer',
    'showProgressBar',
  ];

  booleanKeys.forEach((key) => {
    if (source[key] === undefined) {
      return;
    }
    if (typeof source[key] !== 'boolean') {
      throw new Error(`应用设置 ${key} 必须为布尔值`);
    }
    patch[key] = source[key] as boolean;
  });

  if (source.closeAction !== undefined) {
    if (!isCloseAction(source.closeAction)) {
      throw new Error('应用设置 closeAction 无效');
    }
    patch.closeAction = source.closeAction;
  }

  if (source.trayTheme !== undefined) {
    if (!isTrayTheme(source.trayTheme)) {
      throw new Error('应用设置 trayTheme 无效');
    }
    patch.trayTheme = source.trayTheme;
  }

  if (Object.keys(patch).length === 0) {
    throw new Error('没有可保存的应用设置');
  }

  return patch;
};
