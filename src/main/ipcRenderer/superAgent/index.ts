/**
 * Super Agent 模块文件夹选择对话框。
 */
import { dialog } from 'electron';
import type { BrowserWindow, OpenDialogOptions } from 'electron';
import type { SuperAgentModuleSelection } from '../../../shared/superAgent/contracts';

// 打开文件夹选择框并返回选择对象；取消时返回 null
export async function pickSuperAgentModuleFolder(
  window?: BrowserWindow,
  options?: Partial<OpenDialogOptions>,
): Promise<SuperAgentModuleSelection | null> {
  const dialogOptions: OpenDialogOptions = {
    title: '选择 Super Agent 模块文件夹',
    buttonLabel: '选择文件夹',
    properties: ['openDirectory'],
    ...options,
  };
  const result = window
    ? await dialog.showOpenDialog(window, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions);
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  const picked = result.filePaths[0];
  if (!picked) {
    return null;
  }
  return { kind: 'folder', path: picked };
}
