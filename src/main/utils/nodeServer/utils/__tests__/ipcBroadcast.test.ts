// info 共享广播层测试：全量投递、进度通道节流合并、终态立即发送

import type { BrowserWindow } from 'electron';
import { IpcMainKey } from '../../../../consts';
import { windowBroadcastCenter } from '../../../windowBroadcast/windowBroadcastCenter';

/** 主窗口桩引用（可切换为 null 模拟无主窗口） */
const mockMainWindowRef: { current: unknown } = { current: null };

// info 主窗口持有者桩
jest.mock('../../mainWindow', () => ({
  __esModule: true,
  default: { getMainWindow: () => mockMainWindowRef.current },
}));

// info 壁纸窗口桩（本测试只验证主窗口路径）
jest.mock('../../../desktopWindow', () => ({ WallpaperWindows: [] }));

import { broadcastToAllWindows } from '../ipcBroadcast';

/** 假窗口 */
interface FakeWindow {
  /** 渲染层通道 */
  webContents: { id: number; send: jest.Mock<void, [string, ...unknown[]]> };
  /** 销毁判定 */
  isDestroyed: () => boolean;
}

/** 创建假窗口 */
const createWindow = (id: number): FakeWindow => ({
  webContents: { id, send: jest.fn() },
  isDestroyed: () => false,
});

/** 把假窗口收敛为 BrowserWindow 类型 */
const asWindow = (win: FakeWindow): BrowserWindow => win as unknown as BrowserWindow;

describe('broadcastToAllWindows', () => {
  // info 每例重置节流积压，避免用例间定时器串扰
  beforeEach(() => {
    windowBroadcastCenter.reset();
    mockMainWindowRef.current = null;
  });

  it('普通通道立即投递全部参数', () => {
    // info 主窗口
    const win = createWindow(1);
    broadcastToAllWindows(asWindow(win), 'test:channel', { value: 1 }, 'extra');
    expect(win.webContents.send).toHaveBeenCalledWith('test:channel', { value: 1 }, 'extra');
  });

  it('桌面扫描进度节流合并为最后一次', () => {
    // info 使用假定时器验证尾部节流
    jest.useFakeTimers();
    try {
      // info 主窗口
      const win = createWindow(1);
      broadcastToAllWindows(asWindow(win), IpcMainKey.DesktopLnkScanProgress, { done: 1 });
      broadcastToAllWindows(asWindow(win), IpcMainKey.DesktopLnkScanProgress, { done: 2 });

      // info 节流窗口内不发送
      expect(win.webContents.send).not.toHaveBeenCalled();
      // info 到期后只发最后状态
      jest.advanceTimersByTime(150);
      expect(win.webContents.send).toHaveBeenCalledTimes(1);
      expect(win.webContents.send).toHaveBeenCalledWith(IpcMainKey.DesktopLnkScanProgress, {
        done: 2,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('aria2 进度事件节流，非进度事件立即发送', () => {
    // info 使用假定时器验证通道内事件分流
    jest.useFakeTimers();
    try {
      // info 主窗口
      const win = createWindow(1);

      // info 进度事件进入节流
      broadcastToAllWindows(asWindow(win), IpcMainKey.Aria2MonitorEvent, {
        type: 'task-updated',
        data: [],
      });
      expect(win.webContents.send).not.toHaveBeenCalled();

      // info 终态事件立即发送
      broadcastToAllWindows(asWindow(win), IpcMainKey.Aria2MonitorEvent, {
        type: 'engine-state',
        data: { online: true },
      });
      expect(win.webContents.send).toHaveBeenCalledTimes(1);
      expect(win.webContents.send).toHaveBeenCalledWith(IpcMainKey.Aria2MonitorEvent, {
        type: 'engine-state',
        data: { online: true },
      });

      // info 进度事件到期补发
      jest.advanceTimersByTime(200);
      expect(win.webContents.send).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('无主窗口时不抛错', () => {
    mockMainWindowRef.current = null;
    expect(() => broadcastToAllWindows(null, 'test:channel', { value: 1 })).not.toThrow();
  });
});
