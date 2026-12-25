/**
 * AppUpdater 自动更新设置接入测试：启动检查条件、延迟、去重与差分下载开关。
 */
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { readAutoUpdateSettings } from '../autoUpdateSettings';
import { AppUpdater, resetStartupAutoCheckForTests } from '../index';
import type { AutoUpdateSettings } from '../autoUpdateSettingsCore';

jest.mock('electron-updater', () => {
  const { EventEmitter } = jest.requireActual<typeof import('node:events')>('node:events');
  const instance = new EventEmitter();
  Object.assign(instance, {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    disableDifferentialDownload: false,
    autoRunAppAfterInstall: true,
    checkForUpdates: jest.fn(),
    downloadUpdate: jest.fn(),
    quitAndInstall: jest.fn(),
    setFeedURL: jest.fn(),
  });
  return { autoUpdater: instance };
});

jest.mock('electron', () => ({
  app: { isPackaged: true, getVersion: jest.fn(() => '0.0.6'), getPath: jest.fn(() => '/tmp') },
  BrowserWindow: class {},
  session: { fromPartition: jest.fn(() => ({ setProxy: jest.fn(() => Promise.resolve()) })) },
}));

jest.mock('../autoUpdateSettings', () => ({ readAutoUpdateSettings: jest.fn() }));

jest.mock('../../../aiRuntime/core/downloadProxyStore', () => ({
  resolveDownloadProxy: jest.fn(() => ({ enabled: false, url: '', noProxyRules: [] })),
}));

/** 测试用更新器替身接口 */
interface MockAutoUpdater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  disableDifferentialDownload: boolean;
  checkForUpdates: jest.Mock;
  downloadUpdate: jest.Mock;
  quitAndInstall: jest.Mock;
  setFeedURL: jest.Mock;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  emit: (event: string, ...args: unknown[]) => boolean;
  removeAllListeners: () => unknown;
}

/** 更新器单例替身 */
const mockUpdater = autoUpdater as unknown as MockAutoUpdater;

/** 设置读取模拟 */
const mockReadSettings = readAutoUpdateSettings as jest.MockedFunction<typeof readAutoUpdateSettings>;

/** electron app 模拟 */
const mockApp = app as unknown as { isPackaged: boolean; getVersion: jest.Mock };

/** 构造自动更新设置 */
const createSettings = (overrides: Partial<AutoUpdateSettings> = {}): AutoUpdateSettings => ({
  enabled: true,
  allowDifferential: true,
  ...overrides,
});

/** 推进假定时器并清空微任务队列 */
const flushTimers = async (ms: number): Promise<void> => {
  jest.advanceTimersByTime(ms);
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
};

describe('AppUpdater 自动更新设置接入', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetStartupAutoCheckForTests();
    mockUpdater.removeAllListeners();
    mockUpdater.checkForUpdates.mockReset();
    mockUpdater.downloadUpdate.mockReset();
    mockUpdater.quitAndInstall.mockReset();
    mockUpdater.setFeedURL.mockReset();
    mockUpdater.checkForUpdates.mockResolvedValue({ updateInfo: { version: '0.0.7' } });
    mockUpdater.downloadUpdate.mockResolvedValue(undefined);
    mockUpdater.disableDifferentialDownload = false;
    mockReadSettings.mockReset();
    mockReadSettings.mockReturnValue(createSettings());
    mockApp.isPackaged = true;
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('启用时延迟自动检查一次，且不自动下载', async () => {
    const updater = new AppUpdater();
    updater.scheduleStartupAutoCheck();
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
    await flushTimers(9_999);
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
    await flushTimers(1);
    expect(mockUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(mockUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(mockUpdater.autoDownload).toBe(false);
    expect(updater.getStatus().status).toBe('available');
  });

  it('检查更新固定指向 Yuna 仓库', () => {
    new AppUpdater();
    expect(mockUpdater.setFeedURL).toHaveBeenCalledWith({
      provider: 'github',
      owner: '424490034',
      repo: 'Yuna',
    });
  });

  it('禁用自动更新或未打包环境不安排启动检查', async () => {
    mockReadSettings.mockReturnValue(createSettings({ enabled: false }));
    const disabledUpdater = new AppUpdater();
    disabledUpdater.scheduleStartupAutoCheck();
    await flushTimers(10_000);
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();

    resetStartupAutoCheckForTests();
    mockApp.isPackaged = false;
    mockReadSettings.mockReturnValue(createSettings());
    const unpackagedUpdater = new AppUpdater();
    unpackagedUpdater.scheduleStartupAutoCheck();
    await flushTimers(10_000);
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
  });

  it('重复安排启动检查只触发一次', async () => {
    const updater = new AppUpdater();
    updater.scheduleStartupAutoCheck();
    updater.scheduleStartupAutoCheck();
    await flushTimers(10_000);
    expect(mockUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it('延迟窗口内关闭自动更新则跳过检查', async () => {
    const updater = new AppUpdater();
    updater.scheduleStartupAutoCheck();
    mockReadSettings.mockReturnValue(createSettings({ enabled: false }));
    await flushTimers(10_000);
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
  });

  it('状态已非 idle 时启动检查不覆盖现有状态', async () => {
    const updater = new AppUpdater();
    updater.scheduleStartupAutoCheck();
    mockUpdater.emit('update-available', { version: '0.0.7' });
    expect(updater.getStatus().status).toBe('available');
    await flushTimers(10_000);
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(updater.getStatus().status).toBe('available');
  });

  it('下载前按最新设置开关差分下载', async () => {
    const updater = new AppUpdater();
    mockReadSettings.mockReturnValue(createSettings({ allowDifferential: false }));
    await updater.downloadUpdate();
    expect(mockUpdater.disableDifferentialDownload).toBe(true);
    mockReadSettings.mockReturnValue(createSettings({ allowDifferential: true }));
    await updater.downloadUpdate();
    expect(mockUpdater.disableDifferentialDownload).toBe(false);
    expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(2);
  });
});
