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
      executeCommand(mainWindow, sessionId, command).catch((error) => {
        // 命令启动失败（如 mise node 未就绪）时记录日志，界面已由执行器反馈错误
        console.error('[CliTerminal] executeCommand failed:', error);
      });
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
