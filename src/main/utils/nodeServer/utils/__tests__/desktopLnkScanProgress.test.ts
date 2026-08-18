// info 桌面扫描进度服务与 IPC 注册测试

import { ipcMain } from 'electron';
import { scanProgress, registerScanProgressIpc } from '../desktopLnkScanProgress';
import { IpcMainKey } from '../../../../consts';
import { broadcastToAllWindows } from '../ipcBroadcast';

jest.mock('../ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));
jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() },
}));

describe('scanProgress', () => {
  // info 默认初始状态
  it('初始状态为 idle', () => {
    scanProgress.reset();
    expect(scanProgress.getState()).toEqual({
      status: 'idle',
      phase: 'scan',
      done: 0,
      total: 0,
      percent: 0,
      currentName: '',
    });
  });

  // info report 更新状态并计算 percent
  it('report 更新状态并计算 percent', () => {
    scanProgress.reset({ status: 'running', phase: 'icon', done: 0, total: 10 });
    scanProgress.report({ done: 5, currentName: 'A' });
    const s = scanProgress.getState();
    expect(s.done).toBe(5);
    expect(s.percent).toBe(50);
    expect(s.currentName).toBe('A');
    expect(s.status).toBe('running');
    expect(s.phase).toBe('icon');
  });

  // info percent 超过 100 时封顶
  it('percent 封顶 100', () => {
    scanProgress.reset({ status: 'running', phase: 'icon', done: 0, total: 10 });
    scanProgress.report({ done: 99 });
    expect(scanProgress.getState().percent).toBe(100);
  });

  // info report 触发广播推送
  it('report 触发广播推送', () => {
    scanProgress.reset({ status: 'running', phase: 'scan', done: 0, total: 2 });
    scanProgress.report({ done: 1 });
    expect(broadcastToAllWindows).toHaveBeenCalledWith(
      null,
      IpcMainKey.DesktopLnkScanProgress,
      expect.objectContaining({ done: 1 }),
    );
  });
});

describe('registerScanProgressIpc', () => {
  // info 注册 invoke handler 返回当前状态
  it('注册 invoke handler', () => {
    registerScanProgressIpc();
    expect(ipcMain.handle).toHaveBeenCalledWith(
      IpcMainKey.DesktopLnkScanState,
      expect.any(Function),
    );
  });
});