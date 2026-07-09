/**
 * OpenClaw CLI 终端 IPC 处理器
 */
import { BrowserWindow } from 'electron';
import { ipcMainHandle, ipcMainOn } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import {
  detectOpenClawEnv,
  executeCommand,
  abortCommand,
  destroyAllProcesses,
} from '../../utils/openclaw/cli-terminal';

let mainWindow: BrowserWindow | null = null;

/**
 * 初始化 CLI 终端 IPC 处理器
 */
export function initCliTerminalIpc(window: BrowserWindow): void {
  mainWindow = window;

  // 环境检测
  ipcMainHandle(IpcMainKey.OpenClawCliDetect, async () => {
    return detectOpenClawEnv();
  });

  // 执行命令
  ipcMainOn(
    IpcMainKey.OpenClawCliSessionInput,
    (_, { sessionId, command }: { sessionId: string; command: string }) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return;
      }
      executeCommand(mainWindow, sessionId, command);
    },
  );

  // 终止命令
  ipcMainOn(IpcMainKey.OpenClawCliSessionDestroy, (_, sessionId: string) => {
    abortCommand(sessionId);
  });
}

/**
 * 清理所有进程
 */
export function cleanupCliTerminal(): void {
  destroyAllProcesses();
}
