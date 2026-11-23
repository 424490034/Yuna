import { shell, app } from 'electron';
import os from 'os';
import path from 'path';
import { SystemSettingKeys } from '../../consts/systemSettings';

/**
 * info 打开回收站
 */
export async function openRecycleBin(): Promise<void> {
  try {
    await shell.openExternal('shell:RecycleBinFolder');
  } catch {
    // ignore error
  }
}

/**
 * info 将文件移入系统回收站
 */
export async function trashFile(filePath: string): Promise<void> {
  try {
    // info 外部传入路径可能混用正斜杠，回收站 API 只认系统分隔符
    await shell.trashItem(path.normalize(filePath.replace(/\//g, path.sep)));
  } catch {
    // ignore error
  }
}

/**
 * info 打开“我的电脑” （此电脑）
 */
export async function openMyComputer(): Promise<void> {
  try {
    await shell.openExternal('shell:MyComputerFolder');
  } catch {
    // ignore error
  }
}

/**
 * info 打开控制面板
 */
export async function openControlPanel(): Promise<void> {
  try {
    await shell.openExternal('shell:ControlPanelFolder');
  } catch {
    // ignore error
  }
}

/**
 * info 打开网络
 */
export async function openNetwork(): Promise<void> {
  try {
    await shell.openExternal('shell:NetworkPlacesFolder');
  } catch {
    // ignore error
  }
}

/**
 * info 打开用户文件夹
 */
export async function openUserProfiles(): Promise<void> {
  await shell.openPath(os.homedir());
}

/**
 * info 打开下载文件夹
 */
export async function openDownloads(): Promise<void> {
  await shell.openPath(app.getPath('downloads'));
}

/**
 * info 打开设置面板
 */
export async function openSettings(assign?: SystemSettingKeys): Promise<void> {
  try {
    if (assign) {
      await shell.openExternal(`ms-settings:${assign}`);
      return;
    }
    await shell.openExternal('ms-settings:');
  } catch {
    // ignore error
  }
}

/**
 * info 打开文件资源管理器
 */
export async function openFileExplorer(): Promise<void> {
  // 打开用户主目录，通常是资源管理器的合理默认位置
  await shell.openPath(os.homedir());
}

/**
 * info 用系统默认浏览器打开 URL
 * @param url 要打开的合法 URL 地址
 * @param silent 是否静默处理错误（默认 false 会打印错误，现已移除打印）
 */
export async function openInBrowser(url: string) {
  try {
    await shell.openExternal(url);
  } catch {
    // ignore error
  }
}
