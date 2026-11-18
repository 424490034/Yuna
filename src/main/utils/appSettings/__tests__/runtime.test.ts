import { app as electronApp, dialog as electronDialog } from 'electron';
import type { BrowserWindow } from 'electron';
import {
  DEFAULT_APP_SETTINGS,
  toConfigPatch,
  type AppSettingsConfigStore,
  type AppSettingsSnapshot,
} from '../config';
import {
  ensureExitConfirmation,
  getOpenAtLogin,
  registerWindowCloseBehavior,
  resetAppSettingsRuntime,
  resolveStartupVisibility,
  restartApplication,
  setAppSettingsConfigProvider,
  setOpenAtLogin,
} from '../runtime';

/** 对话框返回值 */
let dialogResponse = 0;

jest.mock('electron', () => ({
  app: {
    isPackaged: true,
    getLoginItemSettings: jest.fn(() => ({ openAtLogin: false })),
    setLoginItemSettings: jest.fn(),
    relaunch: jest.fn(),
    quit: jest.fn(),
  },
  dialog: {
    showMessageBox: jest.fn(async () => ({ response: dialogResponse })),
  },
}));

/** Electron 模拟句柄 */
const electronMock = {
  app: electronApp as unknown as {
    getLoginItemSettings: jest.Mock;
    setLoginItemSettings: jest.Mock;
    relaunch: jest.Mock;
    quit: jest.Mock;
  },
  dialog: electronDialog as unknown as { showMessageBox: jest.Mock },
};

/** 构建设置读取器 */
const createReader = (
  settings: Partial<AppSettingsSnapshot>,
): AppSettingsConfigStore => {
  const record = toConfigPatch({ ...DEFAULT_APP_SETTINGS, ...settings });
  return {
    getUserConfig: <T,>(key?: string, defaultValue?: T): T => {
      const value = key ? record[key] : undefined;
      return (value === undefined ? defaultValue : value) as T;
    },
    setUserConfig: jest.fn(),
  };
};

/** 构建窗口替身 */
const createWindow = () => {
  const listeners: Record<string, (event: { preventDefault: () => void }) => void> =
    {};
  const windowMock = {
    on: jest.fn((event: string, handler: (e: never) => void) => {
      listeners[event] = handler as (event: { preventDefault: () => void }) => void;
    }),
    removeListener: jest.fn(),
    hide: jest.fn(),
    isDestroyed: () => false,
  };
  return { windowMock, listeners };
};

describe('应用设置运行时', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    dialogResponse = 0;
    resetAppSettingsRuntime();
  });

  it('启动可见性按第二个实例、配置与命令行解析', () => {
    expect(
      resolveStartupVisibility({
        readyAction: 'focus',
        argv: [],
        envStartMinimized: true,
        startMinimized: true,
      }),
    ).toBe('focus');
    expect(
      resolveStartupVisibility({
        readyAction: 'show',
        argv: [],
        envStartMinimized: false,
        startMinimized: true,
      }),
    ).toBe('minimize');
    expect(
      resolveStartupVisibility({
        readyAction: 'show',
        argv: ['--openAsHidden'],
        envStartMinimized: false,
        startMinimized: false,
      }),
    ).toBe('hide');
    expect(
      resolveStartupVisibility({
        readyAction: 'show',
        argv: [],
        envStartMinimized: false,
        startMinimized: false,
      }),
    ).toBe('show');
  });

  it('开机启动状态写入系统并持久化', () => {
    const setUserConfig = jest.fn();
    const config = { ...createReader({}), setUserConfig };
    setOpenAtLogin(true, config);
    expect(electronMock.app.setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      args: ['--openAsHidden'],
    });
    expect(setUserConfig).toHaveBeenCalledWith('open-at-login', true);
    electronMock.app.getLoginItemSettings.mockReturnValue({ openAtLogin: true });
    expect(getOpenAtLogin()).toBe(true);
  });

  it('关闭按钮按配置最小化到托盘', () => {
    setAppSettingsConfigProvider(() => createReader({ closeAction: 'tray' }));
    const { windowMock, listeners } = createWindow();
    registerWindowCloseBehavior(windowMock as unknown as BrowserWindow);
    const preventDefault = jest.fn();

    listeners.close?.({
      preventDefault,
    });

    expect(preventDefault).toHaveBeenCalled();
    expect(windowMock.hide).toHaveBeenCalled();
    expect(electronMock.app.quit).not.toHaveBeenCalled();
  });

  it('退出确认取消时保持运行', async () => {
    setAppSettingsConfigProvider(() =>
      createReader({ closeAction: 'quit', confirmBeforeExit: true }),
    );
    const { windowMock, listeners } = createWindow();
    registerWindowCloseBehavior(windowMock as unknown as BrowserWindow);
    const preventDefault = jest.fn();

    listeners.close?.({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(electronMock.app.quit).not.toHaveBeenCalled();
    expect(electronMock.dialog.showMessageBox).toHaveBeenCalled();
  });

  it('退出确认通过后允许退出', async () => {
    dialogResponse = 1;
    setAppSettingsConfigProvider(() => createReader({ confirmBeforeExit: true }));

    await expect(ensureExitConfirmation()).resolves.toBe(true);
    expect(electronMock.dialog.showMessageBox).toHaveBeenCalled();
  });

  it('无需确认时直接允许退出并支持重启', async () => {
    setAppSettingsConfigProvider(() => createReader({ confirmBeforeExit: false }));
    await expect(ensureExitConfirmation()).resolves.toBe(true);
    restartApplication();
    expect(electronMock.app.relaunch).toHaveBeenCalled();
    expect(electronMock.app.quit).toHaveBeenCalled();
  });
});
