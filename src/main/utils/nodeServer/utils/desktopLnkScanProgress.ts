import { ipcMain } from 'electron';
import { IpcMainKey } from '../../../consts';
import { ScanProgressState } from '../types/desktopLnk';
import { broadcastToAllWindows } from './ipcBroadcast';

// 扫描空闲初始状态
const IDLE: ScanProgressState = {
  status: 'idle',
  phase: 'scan',
  done: 0,
  total: 0,
  percent: 0,
  currentName: '',
};

class DesktopLnkScanProgress {
  private state: ScanProgressState = { ...IDLE };

  // 重置扫描状态（可带初始补丁）
  reset(patch: Partial<ScanProgressState> = {}): void {
    this.state = { ...IDLE, ...patch };
    this.emit();
  }

  // 更新扫描状态并广播（percent 由 done/total 推导）
  report(patch: Partial<ScanProgressState>): void {
    const next = { ...this.state, ...patch };
    next.percent =
      next.total > 0 ? Math.min(100, Math.round((next.done / next.total) * 100)) : 0;
    this.state = next;
    this.emit();
  }

  // 拉取当前状态（供 invoke 与单测）
  getState(): ScanProgressState {
    return { ...this.state };
  }

  // 向所有窗口推送最新状态
  private emit(): void {
    broadcastToAllWindows(null, IpcMainKey.DesktopLnkScanProgress, this.getState());
  }
}

export const scanProgress = new DesktopLnkScanProgress();

// 注册 invoke handler：渲染侧挂载时拉取当前状态，避免漏订阅 done 事件
export function registerScanProgressIpc(): void {
  ipcMain.handle(IpcMainKey.DesktopLnkScanState, () => scanProgress.getState());
}