import { BrowserWindow } from 'electron';
import { PreloadPath, KKDesktopPath } from '../../../main';
import type { AIKKDesktopBounds } from '../../aiKK';

/** KK 桌面窗口实例 */
let kkDesktopWin: BrowserWindow | null = null;

/** 关闭 KK 桌面窗口 */
function closeKKDesktopWin(): void {
  if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
    kkDesktopWin.close();
  }
  kkDesktopWin = null;
}

/** 创建 KK 桌面窗口 */
function createKKDesktopWin(bounds: AIKKDesktopBounds): BrowserWindow {
  kkDesktopWin = new BrowserWindow({
    title: 'Yuna KK 桌面助手',
    show: false,
    useContentSize: false,
    thickFrame: false,
    opacity: 0,
    movable: true,
    frame: false,
    resizable: true,
    hasShadow: false,
    transparent: true,
    fullscreenable: false,
    fullscreen: false,
    simpleFullscreen: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    backgroundColor: '#00000000',
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 240,
    minHeight: 140,
    maxWidth: 520,
    maxHeight: 520,
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: false,
      preload: PreloadPath,
    },
  });

  kkDesktopWin.loadURL(KKDesktopPath);
  kkDesktopWin.once('ready-to-show', () => {
    kkDesktopWin?.setOpacity(1);
    kkDesktopWin?.show();
    kkDesktopWin?.focus();
    kkDesktopWin?.setAlwaysOnTop(true, 'screen-saver');
  });
  kkDesktopWin.on('blur', () => {
    if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
      kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  kkDesktopWin.on('focus', () => {
    if (kkDesktopWin && !kkDesktopWin.isDestroyed()) {
      kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });
  kkDesktopWin.on('closed', () => {
    kkDesktopWin = null;
  });

  return kkDesktopWin;
}

/** 打开 KK 桌面窗口 */
function openKKDesktopWin(bounds: AIKKDesktopBounds): BrowserWindow {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    return createKKDesktopWin(bounds);
  }
  kkDesktopWin.show();
  kkDesktopWin.focus();
  kkDesktopWin.setAlwaysOnTop(true, 'screen-saver');
  return kkDesktopWin;
}

/** 显示 KK 桌面窗口 */
function showKKDesktopWin(bounds: AIKKDesktopBounds): BrowserWindow {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    return createKKDesktopWin(bounds);
  }
  kkDesktopWin.show();
  kkDesktopWin.focus();
  return kkDesktopWin;
}

/** 隐藏 KK 桌面窗口 */
function hideKKDesktopWin(): void {
  kkDesktopWin?.hide();
}

/** 获取 KK 桌面窗口 */
function getKKDesktopWin(): BrowserWindow | null {
  if (kkDesktopWin?.isDestroyed()) {
    kkDesktopWin = null;
  }
  return kkDesktopWin;
}

/** 设置 KK 桌面窗口边界 */
function setKKDesktopWinBounds(bounds: AIKKDesktopBounds): void {
  if (!kkDesktopWin || kkDesktopWin.isDestroyed()) {
    return;
  }
  kkDesktopWin.setBounds(bounds);
}

export {
  closeKKDesktopWin,
  createKKDesktopWin,
  getKKDesktopWin,
  hideKKDesktopWin,
  openKKDesktopWin,
  setKKDesktopWinBounds,
  showKKDesktopWin,
};
