/**
 * AppUpdater 全量更新走下载中心测试：路由、校验后登记清理、错误恢复与并发保护。
 */

import { autoUpdater } from 'electron-updater';

import { downloadAppUpdateViaCenter } from '../../../aiRuntime/downloadCenter/appUpdateDownload';
import { readAutoUpdateSettings } from '../autoUpdateSettings';
import {
  cleanupInstalledUpdateInstaller,
  recordPendingInstallerCleanup,
} from '../appUpdateCleanup';
import { AppUpdater, createAppUpdater } from '../index';
import type { AutoUpdateSettings } from '../autoUpdateSettingsCore';

jest.mock('electron-updater', () => {
  const { EventEmitter } =
    jest.requireActual<typeof import('node:events')>('node:events');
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
    httpExecutor: { download: jest.fn() },
  });
  return { autoUpdater: instance };
});

jest.mock('electron', () => ({
  app: {
    isPackaged: true,
    getVersion: jest.fn(() => '1.0.0'),
    getPath: jest.fn(() => '/tmp'),
  },
  BrowserWindow: class {},
  session: {
    fromPartition: jest.fn(() => ({
      setProxy: jest.fn(() => Promise.resolve()),
    })),
  },
}));

jest.mock('../autoUpdateSettings', () => ({
  readAutoUpdateSettings: jest.fn(),
}));

jest.mock('../../../aiRuntime/core/downloadProxyStore', () => ({
  resolveDownloadProxy: jest.fn(() => ({
    enabled: false,
    url: '',
    noProxyRules: [],
  })),
}));

jest.mock('../../../aiRuntime/downloadCenter/appUpdateDownload', () => ({
  downloadAppUpdateViaCenter: jest.fn(),
}));

jest.mock('../appUpdateCleanup', () => ({
  cleanupInstalledUpdateInstaller: jest.fn(async () => undefined),
  recordPendingInstallerCleanup: jest.fn(async () => undefined),
}));

/** 更新器替身 */
interface MockUpdater {
  disableDifferentialDownload: boolean;
  downloadUpdate: jest.Mock;
  httpExecutor: { download: jest.Mock };
  emit: (event: string, ...args: unknown[]) => boolean;
  removeAllListeners: () => void;
}

/** 更新器单例替身 */
const mockUpdater = autoUpdater as unknown as MockUpdater;
/** 初始下载执行器函数（每个用例前恢复，防止失败用例遗留包装） */
const initialExecutorDownload = mockUpdater.httpExecutor.download;
/** 设置读取 mock */
const mockReadSettings = readAutoUpdateSettings as jest.MockedFunction<
  typeof readAutoUpdateSettings
>;
/** 下载中心传输 mock */
const mockCenterDownload = downloadAppUpdateViaCenter as jest.Mock;
/** 清理登记 mock */
const mockRecordCleanup = recordPendingInstallerCleanup as jest.Mock;
/** 启动清理 mock */
const mockStartupCleanup = cleanupInstalledUpdateInstaller as jest.Mock;

/** 构造更新设置 */
const createSettings = (
  overrides: Partial<AutoUpdateSettings> = {},
): AutoUpdateSettings => ({
  enabled: true,
  allowDifferential: true,
  ...overrides,
});

/** 已校验通过的下载中心文件 */
const downloadedFile = {
  gid: 'gid-1',
  directory: '/downloads',
  filePath: '/downloads/Yuna_Setup_1.2.3.exe',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdater.removeAllListeners();
  mockUpdater.disableDifferentialDownload = false;
  mockUpdater.downloadUpdate.mockReset();
  mockUpdater.downloadUpdate.mockResolvedValue(undefined);
  mockUpdater.httpExecutor.download = initialExecutorDownload;
  initialExecutorDownload.mockReset();
  mockReadSettings.mockReturnValue(createSettings());
  mockCenterDownload.mockResolvedValue(downloadedFile);
  mockRecordCleanup.mockResolvedValue(undefined);
  mockStartupCleanup.mockResolvedValue(undefined);
});

describe('AppUpdater 下载中心路由', () => {
  it('默认允许差分时仍由更新器直连下载，不进入下载中心', async () => {
    const originalDownload = mockUpdater.httpExecutor.download;
    const updater = new AppUpdater();

    await updater.downloadUpdate();

    expect(mockUpdater.disableDifferentialDownload).toBe(false);
    expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(mockCenterDownload).not.toHaveBeenCalled();
    expect(mockUpdater.httpExecutor.download).toBe(originalDownload);
    expect(mockRecordCleanup).not.toHaveBeenCalled();
  });

  it('关闭差分时通过下载中心下载，并将校验后的文件登记待清理', async () => {
    mockReadSettings.mockReturnValue(
      createSettings({ allowDifferential: false }),
    );
    const originalDownload = mockUpdater.httpExecutor.download;
    let capturedOptions: Record<string, unknown> = {};
    mockUpdater.downloadUpdate.mockImplementationOnce(async () => {
      await mockUpdater.httpExecutor.download(
        new URL('https://example.com/Yuna_Setup_1.2.3.exe'),
        '/cache/temp-update.exe',
        {
          headers: { Authorization: 'Bearer hidden' },
          onProgress: jest.fn(),
        },
      );
      return ['/cache/temp-update.exe'];
    });
    mockCenterDownload.mockImplementationOnce(
      async (params: Record<string, unknown>) => {
        capturedOptions = params;
        return downloadedFile;
      },
    );

    const updater = new AppUpdater();
    mockUpdater.emit('update-available', { version: '1.2.3' });
    await updater.downloadUpdate();

    expect(mockUpdater.disableDifferentialDownload).toBe(true);
    expect(mockCenterDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://example.com/Yuna_Setup_1.2.3.exe',
        version: '1.2.3',
        destinationFile: '/cache/temp-update.exe',
        headers: { Authorization: 'Bearer hidden' },
        onProgress: expect.any(Function),
        onPaused: expect.any(Function),
        onTaskError: expect.any(Function),
      }),
    );
    expect(capturedOptions.url).toBe(
      'https://example.com/Yuna_Setup_1.2.3.exe',
    );
    expect(mockRecordCleanup).toHaveBeenCalledWith([downloadedFile], '1.2.3');
    expect(mockUpdater.httpExecutor.download).toBe(originalDownload);
  });

  it('下载中心任务失败时上报带操作提示的错误，重试通知写回完成状态', async () => {
    mockReadSettings.mockReturnValue(
      createSettings({ allowDifferential: false }),
    );
    mockUpdater.downloadUpdate.mockImplementationOnce(async () => {
      await mockUpdater.httpExecutor.download(
        new URL('https://example.com/a.exe'),
        '/cache/a.exe',
        {
          onProgress: jest.fn(),
        },
      );
    });
    let onTaskError: ((message: string) => void) | undefined;
    mockCenterDownload.mockImplementationOnce(
      async (params: { onTaskError?: (message: string) => void }) => {
        onTaskError = params.onTaskError;
        return downloadedFile;
      },
    );
    const updater = new AppUpdater();
    mockUpdater.emit('update-available', { version: '1.2.3' });

    await updater.downloadUpdate();
    onTaskError?.('network down');

    expect(updater.getStatus()).toEqual({
      status: 'error',
      info: undefined,
      progress: undefined,
      error: '下载失败：network down。可在下载中心重试或取消该任务',
    });
  });

  it('下载中心任务暂停时推送暂停状态与当前进度', async () => {
    mockReadSettings.mockReturnValue(
      createSettings({ allowDifferential: false }),
    );
    mockUpdater.downloadUpdate.mockImplementationOnce(async () => {
      await mockUpdater.httpExecutor.download(
        new URL('https://example.com/a.exe'),
        '/cache/a.exe',
        { onProgress: jest.fn() },
      );
    });
    let pausedSnapshot: unknown;
    const updater = new AppUpdater();
    mockCenterDownload.mockImplementationOnce(
      async (params: {
        onPaused?: (progress: {
          total: number;
          delta: number;
          transferred: number;
          percent: number;
          bytesPerSecond: number;
        }) => void;
      }) => {
        params.onPaused?.({
          total: 100,
          delta: 40,
          transferred: 40,
          percent: 40,
          bytesPerSecond: 0,
        });
        pausedSnapshot = updater.getStatus();
        return downloadedFile;
      },
    );

    await updater.downloadUpdate();

    expect(pausedSnapshot).toMatchObject({
      status: 'paused',
      progress: {
        total: 100,
        delta: 40,
        transferred: 40,
        percent: 40,
        bytesPerSecond: 0,
      },
    });
  });

  it('下载中心异常时恢复原下载器、允许再次下载且不登记清理', async () => {
    mockReadSettings.mockReturnValue(
      createSettings({ allowDifferential: false }),
    );
    const originalDownload = mockUpdater.httpExecutor.download;
    mockUpdater.downloadUpdate.mockImplementationOnce(async () => {
      await mockUpdater.httpExecutor.download(
        new URL('https://example.com/a.exe'),
        '/cache/a.exe',
        {
          onProgress: jest.fn(),
        },
      );
    });
    mockCenterDownload.mockRejectedValueOnce(new Error('下载中心未就绪'));
    const updater = new AppUpdater();

    await expect(updater.downloadUpdate()).rejects.toThrow('下载中心未就绪');

    expect(updater.getStatus().status).toBe('error');
    expect(updater.getStatus().error).toBe('下载中心未就绪');
    expect(mockUpdater.httpExecutor.download).toBe(originalDownload);
    expect(mockRecordCleanup).not.toHaveBeenCalled();

    mockCenterDownload.mockResolvedValueOnce(downloadedFile);
    mockUpdater.downloadUpdate.mockImplementationOnce(async () => {
      await mockUpdater.httpExecutor.download(
        new URL('https://example.com/a.exe'),
        '/cache/a.exe',
        {
          onProgress: jest.fn(),
        },
      );
    });
    await expect(updater.downloadUpdate()).resolves.toBeUndefined();
    expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(2);
  });

  it('并发调用复用同一轮下载且只覆盖一次下载器', async () => {
    mockReadSettings.mockReturnValue(
      createSettings({ allowDifferential: false }),
    );
    const originalDownload = mockUpdater.httpExecutor.download;
    let finish: (() => void) | undefined;
    mockUpdater.downloadUpdate.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const updater = new AppUpdater();

    const first = updater.downloadUpdate();
    const second = updater.downloadUpdate();
    expect(second).toBe(first);
    for (let i = 0; i < 6; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await Promise.resolve();
    }
    expect(mockUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    finish?.();
    await first;

    expect(mockUpdater.httpExecutor.download).toBe(originalDownload);
    expect(mockRecordCleanup).not.toHaveBeenCalled();
  });

  it('创建全局更新器时触发安装成功后的安装包清理', async () => {
    createAppUpdater();
    await Promise.resolve();
    expect(mockStartupCleanup).toHaveBeenCalledTimes(1);
  });
});
