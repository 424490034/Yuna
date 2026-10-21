// info 托管进程状态广播测试（跃迁广播到全部窗口 + 载荷形状 + 销毁窗口跳过）

import { BrowserWindow } from 'electron';

import { IpcMainKey } from '../../../../consts';
import { broadcastManagedToolStatus } from '../managedToolStatusBroadcast';

// info 构造窗口假体（可控制销毁态与发送记录）
function fakeWindow(destroyed = false) {
  return {
    isDestroyed: () => destroyed,
    webContents: { send: jest.fn() },
  };
}

describe('broadcastManagedToolStatus', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('向全部存活窗口广播状态载荷', () => {
    const win1 = fakeWindow();
    const win2 = fakeWindow();
    jest
      .spyOn(BrowserWindow, 'getAllWindows')
      .mockReturnValue([win1, win2] as unknown as BrowserWindow[]);

    broadcastManagedToolStatus('deepseek-harness', {
      status: 'running',
      url: 'http://127.0.0.1:1',
    });

    expect(win1.webContents.send).toHaveBeenCalledWith(
      IpcMainKey.ManagedToolStatusChanged,
      { tool: 'deepseek-harness', state: { status: 'running', url: 'http://127.0.0.1:1' } },
    );
    expect(win2.webContents.send).toHaveBeenCalledTimes(1);
  });

  it('跳过已销毁窗口', () => {
    const alive = fakeWindow();
    const dead = fakeWindow(true);
    jest
      .spyOn(BrowserWindow, 'getAllWindows')
      .mockReturnValue([alive, dead] as unknown as BrowserWindow[]);

    broadcastManagedToolStatus('hermes-dashboard', { status: 'error' });

    expect(alive.webContents.send).toHaveBeenCalledTimes(1);
    expect(dead.webContents.send).not.toHaveBeenCalled();
  });

  it('单个窗口发送异常不影响其余窗口', () => {
    const broken = fakeWindow();
    broken.webContents.send.mockImplementation(() => {
      throw new Error('window gone');
    });
    const healthy = fakeWindow();
    jest
      .spyOn(BrowserWindow, 'getAllWindows')
      .mockReturnValue([broken, healthy] as unknown as BrowserWindow[]);

    broadcastManagedToolStatus('hermes-dashboard', { status: 'stopped' });

    expect(healthy.webContents.send).toHaveBeenCalledTimes(1);
  });

  it('无窗口时不抛错', () => {
    jest
      .spyOn(BrowserWindow, 'getAllWindows')
      .mockReturnValue([] as unknown as BrowserWindow[]);
    expect(() =>
      broadcastManagedToolStatus('deepseek-harness', { status: 'stopped' }),
    ).not.toThrow();
  });
});
