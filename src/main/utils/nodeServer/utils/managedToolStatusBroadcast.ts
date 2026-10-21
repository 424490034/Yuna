// info 托管进程状态广播（主进程 → 渲染层）
// info DSH / Hermes Dashboard / OpenClaw 的运行状态由主进程持有，
// info 状态跃迁时主动推送，渲染层无需轮询

import { BrowserWindow } from 'electron';

import { IpcMainKey } from '../../../consts';

// info 托管进程状态取值
export type ManagedToolStatus = 'stopped' | 'starting' | 'running' | 'error';

// info 托管进程状态快照（含运行态地址）
export interface ManagedToolStatusState {
  status: ManagedToolStatus;
  url?: string;
}

/**
 * 广播托管进程状态到全部窗口（宿主窗口 / 壁纸窗口 / IDE 独立窗口）。
 * 主进程在每次状态跃迁时调用；渲染层据此即时刷新状态卡，无需轮询。
 * 渲染层按载荷中的 tool 字段过滤，非目标窗口静默忽略。
 */
export function broadcastManagedToolStatus(
  tool: 'deepseek-harness' | 'hermes-dashboard',
  state: ManagedToolStatusState,
): void {
  const payload = { tool, state };
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    try {
      win.webContents.send(IpcMainKey.ManagedToolStatusChanged, payload);
    } catch {
      // info 单个窗口发送失败不影响其余窗口（窗口可能正在销毁）
    }
  }
}
