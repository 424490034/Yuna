import type { BrowserWindow } from 'electron';
import { getNative } from '../native';
import type { WebNative } from '../native';
import {
  queryDesktopVideoPlayStatus,
  VideoPlayOrPause,
} from '../videoControl';
import {
  pauseWallpaper,
  resetWallpaperVisibilityState,
  resumeWallpaper,
} from '../wallpaperHealth';
import { setWallpaperWindows } from '../state';
import { IpcMainKey } from '../../../consts';
import { DesktopPlayKeys } from '../../../../renderer/src/features/videoDesktop/consts/desktopPlay';

jest.mock('../native', () => ({
  getNative: jest.fn(),
}));

jest.mock('../videoControl', () => ({
  VideoPlayOrPause: jest.fn(),
  queryDesktopVideoPlayStatus: jest.fn(),
}));

jest.mock('../../logger', () => ({
  debugLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    log: jest.fn(),
  },
}));

// info 原生模块 getNative mock
const getNativeMock = getNative as jest.MockedFunction<typeof getNative>;
// info 播放状态通知 mock
const playOrPauseMock = VideoPlayOrPause as jest.MockedFunction<
  typeof VideoPlayOrPause
>;
// info 播放状态查询 mock
const queryPlayStatusMock = queryDesktopVideoPlayStatus as jest.MockedFunction<
  typeof queryDesktopVideoPlayStatus
>;

// info 构造壁纸窗口测试替身
const createFakeWindow = () => {
  // info 原生窗口句柄缓冲区
  const handle = Buffer.from([1]);
  // info 渲染进程通道 mock
  const webContents = {
    send: jest.fn(),
    isDestroyed: jest.fn(() => false),
  };
  // info 窗口对象 mock
  const win = {
    isDestroyed: jest.fn(() => false),
    getNativeWindowHandle: jest.fn(() => handle),
    webContents,
  };

  return {
    win: win as unknown as BrowserWindow,
    webContents,
    handle,
  };
};

describe('wallpaperHealth 锁屏暂停与恢复', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    queryPlayStatusMock.mockReturnValue(DesktopPlayKeys.Play);
    resetWallpaperVisibilityState();
    setWallpaperWindows([]);
  });

  afterEach(() => {
    jest.useRealTimers();
    resetWallpaperVisibilityState();
    setWallpaperWindows([]);
  });

  it('暂停时逐窗口通知渲染层挂起并暂停视频', () => {
    // info 准备原生模块与两个壁纸窗口
    const pauseWindowMock = jest.fn(() => true);
    const pauseGlobalMock = jest.fn(() => true);
    const native = {
      pauseWallpaper: pauseGlobalMock,
      pauseWallpaperWindow: pauseWindowMock,
    } as unknown as WebNative;
    getNativeMock.mockReturnValue(native);
    const first = createFakeWindow();
    const second = createFakeWindow();
    setWallpaperWindows([first.win, second.win]);

    // info 执行暂停
    const result = pauseWallpaper();

    expect(result).toBe(true);
    expect(first.webContents.send).toHaveBeenCalledWith(
      IpcMainKey.WallpaperVisibilityChange,
      [true],
    );
    expect(second.webContents.send).toHaveBeenCalledWith(
      IpcMainKey.WallpaperVisibilityChange,
      [true],
    );
    expect(pauseWindowMock).toHaveBeenCalledWith(first.handle);
    expect(pauseWindowMock).toHaveBeenCalledWith(second.handle);
    expect(pauseGlobalMock).not.toHaveBeenCalled();
    expect(playOrPauseMock).toHaveBeenCalledWith(DesktopPlayKeys.Pause);
  });

  it('缺少逐窗口暂停能力时回退全局暂停', () => {
    // info 仅提供全局暂停接口
    const pauseGlobalMock = jest.fn(() => true);
    const native = {
      pauseWallpaper: pauseGlobalMock,
    } as unknown as WebNative;
    getNativeMock.mockReturnValue(native);
    const first = createFakeWindow();
    setWallpaperWindows([first.win]);

    // info 执行暂停
    const result = pauseWallpaper();

    expect(result).toBe(true);
    expect(pauseGlobalMock).toHaveBeenCalledTimes(1);
    expect(first.webContents.send).toHaveBeenCalledWith(
      IpcMainKey.WallpaperVisibilityChange,
      [true],
    );
    expect(playOrPauseMock).toHaveBeenCalledWith(DesktopPlayKeys.Pause);
  });

  it('恢复时按 200ms 错峰显示窗口并仅校正一次 Z-order', async () => {
    // info 使用假定时器验证错峰间隔
    jest.useFakeTimers();
    const resumeWindowMock = jest.fn(() => true);
    const resumeGlobalMock = jest.fn(() => true);
    const refreshZOrderMock = jest.fn(() => true);
    const native = {
      resumeWallpaper: resumeGlobalMock,
      resumeWallpaperWindow: resumeWindowMock,
      refreshZOrder: refreshZOrderMock,
    } as unknown as WebNative;
    getNativeMock.mockReturnValue(native);
    const first = createFakeWindow();
    const second = createFakeWindow();
    setWallpaperWindows([first.win, second.win]);

    // info 启动恢复，首个窗口立即显示
    const task = resumeWallpaper();
    expect(resumeWindowMock).toHaveBeenCalledTimes(1);
    expect(resumeWindowMock).toHaveBeenCalledWith(first.handle);
    expect(first.webContents.send).toHaveBeenCalledWith(
      IpcMainKey.WallpaperVisibilityChange,
      [false],
    );
    expect(second.webContents.send).not.toHaveBeenCalled();

    // info 199ms 时第二个窗口仍未恢复
    await jest.advanceTimersByTimeAsync(199);
    expect(resumeWindowMock).toHaveBeenCalledTimes(1);

    // info 满 200ms 后第二个窗口恢复并完成收尾
    await jest.advanceTimersByTimeAsync(1);
    const result = await task;
    expect(result).toBe(true);
    expect(resumeWindowMock).toHaveBeenCalledTimes(2);
    expect(resumeWindowMock).toHaveBeenCalledWith(second.handle);
    expect(second.webContents.send).toHaveBeenCalledWith(
      IpcMainKey.WallpaperVisibilityChange,
      [false],
    );
    expect(refreshZOrderMock).toHaveBeenCalledTimes(1);
    expect(resumeGlobalMock).not.toHaveBeenCalled();
    // info 未配对挂起的恢复不覆盖用户播放状态
    expect(playOrPauseMock).not.toHaveBeenCalled();
  });

  it('挂起前用户已暂停时恢复后保持暂停状态', async () => {
    // info 用户先手动暂停壁纸
    queryPlayStatusMock.mockReturnValue(DesktopPlayKeys.Pause);
    const resumeWindowMock = jest.fn(() => true);
    const native = {
      pauseWallpaperWindow: jest.fn(() => true),
      resumeWallpaperWindow: resumeWindowMock,
      refreshZOrder: jest.fn(() => true),
    } as unknown as WebNative;
    getNativeMock.mockReturnValue(native);
    const first = createFakeWindow();
    setWallpaperWindows([first.win]);

    // info 锁屏挂起再恢复后仍保持暂停
    expect(pauseWallpaper()).toBe(true);
    expect(await resumeWallpaper()).toBe(true);
    const playCalls = playOrPauseMock.mock.calls.map((call) => call[0]);
    expect(playCalls).toEqual([DesktopPlayKeys.Pause, DesktopPlayKeys.Pause]);
    expect(resumeWindowMock).toHaveBeenCalledTimes(1);
  });

  it('错峰恢复期间再次暂停时取消剩余窗口恢复', async () => {
    // info 使用假定时器模拟恢复中途锁屏
    jest.useFakeTimers();
    const resumeWindowMock = jest.fn(() => true);
    const pauseWindowMock = jest.fn(() => true);
    const refreshZOrderMock = jest.fn(() => true);
    const native = {
      pauseWallpaper: jest.fn(() => true),
      pauseWallpaperWindow: pauseWindowMock,
      resumeWallpaperWindow: resumeWindowMock,
      refreshZOrder: refreshZOrderMock,
    } as unknown as WebNative;
    getNativeMock.mockReturnValue(native);
    const first = createFakeWindow();
    const second = createFakeWindow();
    setWallpaperWindows([first.win, second.win]);

    // info 启动恢复后立即再次暂停
    const task = resumeWallpaper();
    expect(resumeWindowMock).toHaveBeenCalledTimes(1);
    expect(pauseWallpaper()).toBe(true);

    // info 等待错峰计时结束后恢复流程已取消
    await jest.advanceTimersByTimeAsync(200);
    const result = await task;
    expect(result).toBe(true);
    expect(resumeWindowMock).toHaveBeenCalledTimes(1);
    expect(second.webContents.send).not.toHaveBeenCalledWith(
      IpcMainKey.WallpaperVisibilityChange,
      [false],
    );
    expect(refreshZOrderMock).not.toHaveBeenCalled();
    expect(playOrPauseMock).toHaveBeenCalledWith(DesktopPlayKeys.Pause);
    expect(playOrPauseMock).not.toHaveBeenCalledWith(DesktopPlayKeys.Play);
  });
});
