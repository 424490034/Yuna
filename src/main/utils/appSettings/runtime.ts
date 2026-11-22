import { BrowserWindow, app, dialog } from 'electron';
import {
  DEFAULT_APP_SETTINGS,
  OPEN_AT_LOGIN_ARGS,
  readAppSettings,
  type AppSettingsConfigStore,
  type AppSettingsSnapshot,
} from './config';

/** 启动时窗口可见性策略 */
export type StartupVisibility = 'focus' | 'minimize' | 'hide' | 'show';

/** 配置读取提供者 */
let configProvider: (() => AppSettingsConfigStore | null) | null = null;

/** 关闭流程是否已确认，确认后允许窗口真正关闭 */
let quitFlowStarted = false;

/** 退出前确认是否已通过 */
let exitConfirmed = false;

/** 正在展示的确认弹窗 */
let confirmPromise: Promise<boolean> | null = null;

/** 当前登记生命周期的主窗口 */
let lifecycleWindow: BrowserWindow | null = null;

/** 注册配置读取提供者 */
export const setAppSettingsConfigProvider = (
  provider: () => AppSettingsConfigStore | null,
) => {
  configProvider = provider;
};

/** 读取配置读取提供者 */
export const getAppSettingsConfig = (): AppSettingsConfigStore | null =>
  configProvider?.() ?? null;

/** 读取当前应用设置快照 */
export const getAppSettingsSnapshot = (): AppSettingsSnapshot => {
  const config = getAppSettingsConfig();
  if (!config) {
    return { ...DEFAULT_APP_SETTINGS };
  }
  try {
    return readAppSettings(config);
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
};

/** 读取系统开机启动状态 */
export const getOpenAtLogin = (): boolean => {
  try {
    return app.getLoginItemSettings({ args: OPEN_AT_LOGIN_ARGS }).openAtLogin;
  } catch {
    return getAppSettingsSnapshot().openAtLogin;
  }
};

/** 同步开机启动状态到系统并持久化 */
export const setOpenAtLogin = (
  enabled: boolean,
  config = getAppSettingsConfig(),
) => {
  const options: Electron.Settings = {
    openAtLogin: enabled,
    args: [...OPEN_AT_LOGIN_ARGS],
  };
  if (!app.isPackaged) {
    options.path = process.execPath;
  }
  app.setLoginItemSettings(options);
  config?.setUserConfig('open-at-login', enabled);
};

/** 切换开机启动并返回新状态 */
export const toggleOpenAtLogin = (): boolean => {
  const next = !getOpenAtLogin();
  setOpenAtLogin(next);
  return next;
};

/** 解析启动窗口可见性，保持命令行与配置语义一致 */
export const resolveStartupVisibility = (input: {
  readyAction: 'focus' | 'show';
  argv: string[];
  envStartMinimized: boolean;
  startMinimized: boolean;
}): StartupVisibility => {
  if (input.readyAction === 'focus') {
    return 'focus';
  }
  if (input.envStartMinimized || input.startMinimized) {
    return 'minimize';
  }
  if (input.argv.includes('--openAsHidden')) {
    return 'hide';
  }
  return 'show';
};

/** 展示退出确认弹窗 */
const showExitConfirm = async (): Promise<boolean> => {
  const options: Electron.MessageBoxOptions = {
    type: 'question',
    title: '确认退出',
    message: '确定要退出应用吗？',
    detail: '退出后下载任务将暂停，托盘图标会消失。',
    buttons: ['取消', '退出'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const result =
    lifecycleWindow && !lifecycleWindow.isDestroyed()
      ? await dialog.showMessageBox(lifecycleWindow, options)
      : await dialog.showMessageBox(options);
  return result.response === 1;
};

/**
 * 确认是否允许退出
 * 已确认或无需确认时返回 true，否则等待用户选择
 */
export const ensureExitConfirmation = async (): Promise<boolean> => {
  if (exitConfirmed) {
    quitFlowStarted = true;
    return true;
  }
  if (confirmPromise) {
    return confirmPromise;
  }
  if (!getAppSettingsSnapshot().confirmBeforeExit) {
    exitConfirmed = true;
    quitFlowStarted = true;
    return true;
  }

  confirmPromise = showExitConfirm()
    .then((confirmed) => {
      if (confirmed) {
        exitConfirmed = true;
        quitFlowStarted = true;
      }
      return confirmed;
    })
    .finally(() => {
      confirmPromise = null;
    });

  return confirmPromise;
};

/** 登记主窗口关闭行为，返回卸载函数 */
export const registerWindowCloseBehavior = (
  window: BrowserWindow,
): (() => void) => {
  lifecycleWindow = window;

  const handleClose = (event: Electron.Event) => {
    if (quitFlowStarted) {
      return;
    }
    const settings = getAppSettingsSnapshot();
    if (settings.closeAction === 'tray') {
      event.preventDefault();
      window.hide();
      return;
    }
    if (settings.confirmBeforeExit) {
      event.preventDefault();
      void ensureExitConfirmation().then((confirmed) => {
        if (confirmed) {
          app.quit();
        }
      });
    }
  };

  window.on('close', handleClose);

  return () => {
    window.removeListener('close', handleClose);
    if (lifecycleWindow === window) {
      lifecycleWindow = null;
    }
  };
};

/** 标记退出已确认，供托盘退出与重启复用 */
export const markExitConfirmed = () => {
  exitConfirmed = true;
  quitFlowStarted = true;
};

/** 退出被取消后重置确认状态，允许下次重新确认 */
export const resetExitConfirmation = () => {
  exitConfirmed = false;
  quitFlowStarted = false;
};

/** 重启应用，复用既有退出清理流程 */
export const restartApplication = () => {
  markExitConfirmed();
  app.relaunch();
  app.quit();
};

/** 重置退出状态，仅供测试使用 */
export const resetAppSettingsRuntime = () => {
  quitFlowStarted = false;
  exitConfirmed = false;
  confirmPromise = null;
  lifecycleWindow = null;
  configProvider = null;
};
