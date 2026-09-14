import { BrowserWindow } from 'electron';
import path from 'node:path';
import { PreloadPath } from '../../../main';
import { appPath, isDevelopment } from '../../../config/config';
import { IpcMainKey } from '../../../consts';
import {
  attachPreventUnloadConfirm,
  registerYunaHostWindow,
} from './yunaAppWindow';

/** IDE 窗口边界 */
export interface IdeWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** IDE 窗口打开参数 */
export type IdeOpenWindowParams = {
  /** 打开的项目路径 */
  projectPath?: string;
  /** 打开的文件路径 */
  filePath?: string;
};

const IDE_WIN_MIN_WIDTH = 900;
const IDE_WIN_MIN_HEIGHT = 600;
const IDE_WIN_MAX_WIDTH = 10000;
const IDE_WIN_MAX_HEIGHT = 10000;

/** IDE 窗口实例集合 */
const ideWins = new Set<BrowserWindow>();

// IDE 窗口图标路径
const ideIconPath = path.join(
  appPath,
  isDevelopment ? './assets/ide.png' : '../assets/ide.png',
);

/**
 * 生成 IDE 页面访问地址
 * 开发环境走 Vite Dev Server（子目录 html），生产环境指向打包产物（保留 packages/ide 目录结构）
 */
const createIdeUrl = (params?: IdeOpenWindowParams): string => {
  const baseUrl = isDevelopment
    ? `http://127.0.0.1:${process.env.PORT || 3000}/packages/ide/ide.html`
    : `file://${path.resolve(
        appPath,
        'dist-electron/renderer/packages/ide',
        'ide.html',
      )}`;

  if (!params?.projectPath && !params?.filePath) {
    return baseUrl;
  }

  const url = new URL(baseUrl);

  if (params.projectPath) {
    url.searchParams.set('projectPath', params.projectPath);
  }

  if (params.filePath) {
    url.searchParams.set('filePath', params.filePath);
  }

  return url.toString();
};

/** 创建 IDE 窗口 */
function createIdeWin(params?: IdeOpenWindowParams): BrowserWindow {
  const ideWin = new BrowserWindow({
    title: 'Yuna IDE',
    icon: ideIconPath,
    show: false,
    width: 1200,
    height: 800,
    minWidth: IDE_WIN_MIN_WIDTH,
    minHeight: IDE_WIN_MIN_HEIGHT,
    frame: false,
    resizable: true,
    movable: true,
    backgroundColor: '#1e1f22',
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: true,
      preload: PreloadPath,
    },
  });

  ideWins.add(ideWin);
  // info 注册 async 宿主窗口身份，async 独立窗口通道凭 yunaWinId 定位窗口
  const yunaWinId = registerYunaHostWindow(ideWin);
  // info 挂载未保存修改关闭确认（渲染层 beforeunload 拦截时弹窗兜底）
  attachPreventUnloadConfirm(ideWin);
  const url = new URL(createIdeUrl(params));
  url.searchParams.set('yunaWinId', yunaWinId);
  ideWin.loadURL(url.toString());
  ideWin.once('ready-to-show', () => {
    ideWin.show();
    ideWin.focus();
  });
  ideWin.on('closed', () => {
    ideWins.delete(ideWin);
  });

  return ideWin;
}

/** 打开 IDE 窗口（单例复用：已有存活窗口时置前聚焦并推送打开参数，避免多窗口造成视图/状态分裂） */
function openIdeWin(params?: IdeOpenWindowParams): BrowserWindow {
  for (const win of ideWins) {
    if (!win.isDestroyed()) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
      // info 复用窗口时 URL 参数无法生效，携带项目路径则推送渲染层切换工作区
      if (params?.projectPath) {
        win.webContents.send(IpcMainKey.IdeWindowOpenParams, params);
      }
      return win;
    }
  }
  return createIdeWin(params);
}

/** 打开 IDE 调试窗口（复用单例，打开后自动附上独立 DevTools 便于调试） */
function openIdeWinForDebug(params?: IdeOpenWindowParams): BrowserWindow {
  const ideWin = openIdeWin(params);
  if (!ideWin.webContents.isDevToolsOpened()) {
    ideWin.webContents.openDevTools({ mode: 'detach' });
  }
  return ideWin;
}

/** 获取当前调用方 IDE 窗口 */
function getCurrentIdeWin(webContents: Electron.WebContents): BrowserWindow | null {
  const targetWindow = BrowserWindow.fromWebContents(webContents);

  if (!targetWindow || targetWindow.isDestroyed() || !ideWins.has(targetWindow)) {
    return null;
  }

  return targetWindow;
}

/** 获取任一存活的 IDE 窗口 */
function getIdeWin(): BrowserWindow | undefined {
  for (const win of ideWins) {
    if (!win.isDestroyed()) {
      return win;
    }
  }
  return undefined;
}

/** 判断 IDE 窗口边界是否有效 */
function isValidIdeWindowBounds(bounds: IdeWindowBounds): boolean {
  return (
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y) &&
    Number.isFinite(bounds.width) &&
    Number.isFinite(bounds.height) &&
    bounds.width >= IDE_WIN_MIN_WIDTH &&
    bounds.height >= IDE_WIN_MIN_HEIGHT &&
    bounds.width <= IDE_WIN_MAX_WIDTH &&
    bounds.height <= IDE_WIN_MAX_HEIGHT
  );
}

/** 最小化当前 IDE 窗口 */
function minimizeCurrentIdeWin(webContents: Electron.WebContents): void {
  getCurrentIdeWin(webContents)?.minimize();
}

/** 切换当前 IDE 窗口最大化状态 */
function toggleMaximizeCurrentIdeWin(webContents: Electron.WebContents): boolean {
  const targetWindow = getCurrentIdeWin(webContents);

  if (!targetWindow) {
    return false;
  }

  if (targetWindow.isMaximized()) {
    targetWindow.unmaximize();
    return false;
  }

  targetWindow.maximize();
  return true;
}

/** 关闭当前 IDE 窗口 */
function closeCurrentIdeWin(webContents: Electron.WebContents): void {
  getCurrentIdeWin(webContents)?.close();
}

/** 获取当前 IDE 窗口最大化状态 */
function isCurrentIdeWinMaximized(webContents: Electron.WebContents): boolean {
  return getCurrentIdeWin(webContents)?.isMaximized() ?? false;
}

/** 获取当前 IDE 窗口边界 */
function getCurrentIdeWinBounds(webContents: Electron.WebContents): IdeWindowBounds | null {
  return getCurrentIdeWin(webContents)?.getBounds() ?? null;
}

/** 设置当前 IDE 窗口边界 */
function setCurrentIdeWinBounds(
  webContents: Electron.WebContents,
  bounds: IdeWindowBounds,
): void {
  const targetWindow = getCurrentIdeWin(webContents);

  if (!targetWindow || targetWindow.isMaximized() || !isValidIdeWindowBounds(bounds)) {
    return;
  }

  targetWindow.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: Math.max(bounds.width, IDE_WIN_MIN_WIDTH),
    height: Math.max(bounds.height, IDE_WIN_MIN_HEIGHT),
  });
}

export {
  closeCurrentIdeWin,
  getCurrentIdeWinBounds,
  getIdeWin,
  isCurrentIdeWinMaximized,
  minimizeCurrentIdeWin,
  openIdeWin,
  openIdeWinForDebug,
  setCurrentIdeWinBounds,
  toggleMaximizeCurrentIdeWin,
};
