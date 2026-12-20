/**
 * Super Agent 模块文件夹选择 IPC 注册。
 */
import { BrowserWindow } from 'electron';
import { IpcMainKey } from '../../consts';
import { ipcMainHandle } from '../ipcMain';
import { pickSuperAgentModuleFolder } from './index';

// 是否已完成注册
let registered = false;

// 注册 Super Agent 对话框 IPC
export function registerSuperAgentIpc(): void {
  if (registered) {
    return;
  }
  registered = true;
  ipcMainHandle(IpcMainKey.SuperAgentPickModuleFolder, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? undefined;
    return pickSuperAgentModuleFolder(window);
  });
}
