/**
 * 执行审批 IPC 处理器
 */
import { BrowserWindow, IpcMainInvokeEvent, IpcMainEvent } from 'electron';
import { ipcMainHandle, ipcMainOn } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import {
  getApprovalManager,
} from '../../utils/openclaw/approval/manager';
import type { ExecApprovalDecision } from '../../utils/openclaw/approval/types';
import { logger } from '../../utils/openclaw/utils/logger';

/**
 * 初始化审批 IPC 处理器
 */
export function initExecApprovalIpc(_mainWindow: BrowserWindow): void {
  const manager = getApprovalManager();

  ipcMainHandle(IpcMainKey.OpenClawExecApprovalGetQueue, async () => {
    return manager.getQueue();
  });

  ipcMainHandle(
    IpcMainKey.OpenClawExecApprovalResolve,
    async (
      _event: IpcMainInvokeEvent,
      id: string,
      decision: ExecApprovalDecision,
    ) => {
      return manager.resolve(id, decision);
    },
  );

  ipcMainOn(IpcMainKey.OpenClawExecApprovalSubscribe, (event: IpcMainEvent) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) {
      manager.subscribe(window);
    }
  });

  ipcMainOn(IpcMainKey.OpenClawExecApprovalUnsubscribe, (event: IpcMainEvent) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) {
      manager.unsubscribe(window);
    }
  });

  logger.info('[ExecApproval] IPC 处理器已初始化');
}
