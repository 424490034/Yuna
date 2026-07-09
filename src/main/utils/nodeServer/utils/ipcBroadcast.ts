import { BrowserWindow } from 'electron';
import { WallpaperWindows } from '../../desktopWindow';
import mainWindowHolder from '../mainWindow';

// info 向所有窗口广播IPC事件 包括主窗口和所有壁纸窗口
export const broadcastToAllWindows = (
  mainWindow: BrowserWindow | null,
  channel: string,
  ...args: unknown[]
) => {
  const resolvedMainWindow = mainWindow ?? mainWindowHolder.getMainWindow();

  // info 通知主窗口
  if (resolvedMainWindow && !resolvedMainWindow.isDestroyed()) {
    resolvedMainWindow.webContents.send(channel, ...args);
  }

  // info 通知所有壁纸窗口
  WallpaperWindows.forEach((win) => {
    if (win && !win.isDestroyed() && win.webContents) {
      win.webContents.send(channel, ...args);
    }
  });
};
