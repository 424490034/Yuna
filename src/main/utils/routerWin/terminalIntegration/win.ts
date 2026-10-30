import { BrowserWindow } from 'electron';
import path from 'node:path';
import { IpcMainKey } from '../../../consts';
import { PreloadPath, TerminalIntegrationPath } from '../../../main';
import { appPath, isDevelopment } from '../../../config/config';
import { registerYunaPlatformWindow } from '../ide/yunaAppWindow';

export interface TerminalIntegrationWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TerminalIntegrationOpenWindowParams = {
  projectId?: number;
  projectName?: string;
  path?: string;
  sessionId?: string;
  order?: string;
  title?: string;
  autoExec?: boolean;
};

const TERMINAL_INTEGRATION_MIN_WIDTH = 900;
const TERMINAL_INTEGRATION_MIN_HEIGHT = 600;
const TERMINAL_INTEGRATION_MAX_WIDTH = 10000;
const TERMINAL_INTEGRATION_MAX_HEIGHT = 10000;

// 终端集成窗口实例集合
const terminalIntegrationWins = new Set<BrowserWindow>();

// 生成终端集成窗口访问地址
const createTerminalIntegrationUrl = (
  params?: TerminalIntegrationOpenWindowParams,
): string => {
  if (
    params?.projectId === undefined &&
    !params?.projectName &&
    !params?.path &&
    !params?.sessionId &&
    !params?.order &&
    !params?.title &&
    params?.autoExec === undefined
  ) {
    return TerminalIntegrationPath;
  }

  const url = new URL(TerminalIntegrationPath);

  if (params.projectId !== undefined) {
    url.searchParams.set('projectId', String(params.projectId));
  }

  if (params.projectName) {
    url.searchParams.set('projectName', params.projectName);
  }

  if (params.path) {
    url.searchParams.set('path', params.path);
  }

  if (params.sessionId) {
    url.searchParams.set('sessionId', params.sessionId);
  }

  if (params.order) {
    url.searchParams.set('order', params.order);
  }

  if (params.title) {
    url.searchParams.set('title', params.title);
  }

  if (params.autoExec !== undefined) {
    url.searchParams.set('autoExec', String(params.autoExec));
  }

  return url.toString();
};

// 终端集成窗口图标路径
const terminalIntegrationIconPath = path.join(
  appPath,
  isDevelopment ? './assets/terminal.png' : '../assets/terminal.png',
);

// 创建终端集成窗口
function createTerminalIntegrationWin(
  params?: TerminalIntegrationOpenWindowParams,
): BrowserWindow {
  const terminalIntegrationWin = new BrowserWindow({
    title: '终端集成',
    icon: terminalIntegrationIconPath,
    show: false,
    width: 1200,
    height: 800,
    minWidth: TERMINAL_INTEGRATION_MIN_WIDTH,
    minHeight: TERMINAL_INTEGRATION_MIN_HEIGHT,
    frame: false,
    resizable: true,
    movable: true,
    backgroundColor: '#0c0c0c',
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      preload: PreloadPath,
    },
  });

  terminalIntegrationWins.add(terminalIntegrationWin);
  // info 终端集成窗口登记为 yuna 平台窗口：终端 AI 抽屉的 chat:send 事件按 yunaWinId 投递回本窗口
  const terminalWindowUrl = registerYunaPlatformWindow(
    terminalIntegrationWin,
    'terminal',
    createTerminalIntegrationUrl(params),
  ).url;
  terminalIntegrationWin.loadURL(terminalWindowUrl);
  terminalIntegrationWin.once('ready-to-show', () => {
    terminalIntegrationWin.show();
    terminalIntegrationWin.focus();
  });
  terminalIntegrationWin.on('closed', () => {
    terminalIntegrationWins.delete(terminalIntegrationWin);
  });

  return terminalIntegrationWin;
}

// 获取可复用的终端集成窗口
function getReusableTerminalIntegrationWin(): BrowserWindow | null {
  for (const terminalIntegrationWin of terminalIntegrationWins) {
    if (!terminalIntegrationWin.isDestroyed()) {
      return terminalIntegrationWin;
    }
  }

  return null;
}

// 打开新的终端集成窗口
function openTerminalIntegrationWin(
  params?: TerminalIntegrationOpenWindowParams,
): BrowserWindow {
  const reusableWindow = getReusableTerminalIntegrationWin();

  if (!reusableWindow) {
    return createTerminalIntegrationWin(params);
  }

  if (reusableWindow.isMinimized()) {
    reusableWindow.restore();
  }

  reusableWindow.show();
  reusableWindow.focus();

  if (params) {
    if (reusableWindow.webContents.isLoading()) {
      reusableWindow.webContents.once('did-finish-load', () => {
        if (!reusableWindow.isDestroyed()) {
          reusableWindow.webContents.send(IpcMainKey.TerminalIntegrationPaneOpen, params);
        }
      });
    } else {
      reusableWindow.webContents.send(IpcMainKey.TerminalIntegrationPaneOpen, params);
    }
  }

  return reusableWindow;
}

// 获取当前调用方对应的终端集成窗口
function getCurrentTerminalIntegrationWin(
  webContents: Electron.WebContents,
): BrowserWindow | null {
  const targetWindow = BrowserWindow.fromWebContents(webContents);

  if (
    !targetWindow ||
    targetWindow.isDestroyed() ||
    !terminalIntegrationWins.has(targetWindow)
  ) {
    return null;
  }

  return targetWindow;
}

// 判断终端集成窗口边界是否有效
function isValidTerminalIntegrationWindowBounds(
  bounds: TerminalIntegrationWindowBounds,
): boolean {
  return (
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y) &&
    Number.isFinite(bounds.width) &&
    Number.isFinite(bounds.height) &&
    bounds.width >= TERMINAL_INTEGRATION_MIN_WIDTH &&
    bounds.height >= TERMINAL_INTEGRATION_MIN_HEIGHT &&
    bounds.width <= TERMINAL_INTEGRATION_MAX_WIDTH &&
    bounds.height <= TERMINAL_INTEGRATION_MAX_HEIGHT
  );
}

// 最小化当前终端集成窗口
function minimizeCurrentTerminalIntegrationWin(
  webContents: Electron.WebContents,
): void {
  getCurrentTerminalIntegrationWin(webContents)?.minimize();
}

// 切换当前终端集成窗口最大化状态
function toggleMaximizeCurrentTerminalIntegrationWin(
  webContents: Electron.WebContents,
): boolean {
  const targetWindow = getCurrentTerminalIntegrationWin(webContents);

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

// 关闭当前终端集成窗口
function closeCurrentTerminalIntegrationWin(
  webContents: Electron.WebContents,
): void {
  getCurrentTerminalIntegrationWin(webContents)?.close();
}

// 获取当前终端集成窗口最大化状态
function isCurrentTerminalIntegrationWinMaximized(
  webContents: Electron.WebContents,
): boolean {
  return getCurrentTerminalIntegrationWin(webContents)?.isMaximized() ?? false;
}

// 获取当前终端集成窗口边界
function getCurrentTerminalIntegrationWinBounds(
  webContents: Electron.WebContents,
): TerminalIntegrationWindowBounds | null {
  return getCurrentTerminalIntegrationWin(webContents)?.getBounds() ?? null;
}

// 设置当前终端集成窗口边界
function setCurrentTerminalIntegrationWinBounds(
  webContents: Electron.WebContents,
  bounds: TerminalIntegrationWindowBounds,
): void {
  const targetWindow = getCurrentTerminalIntegrationWin(webContents);

  if (
    !targetWindow ||
    targetWindow.isMaximized() ||
    !isValidTerminalIntegrationWindowBounds(bounds)
  ) {
    return;
  }

  targetWindow.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: Math.max(bounds.width, TERMINAL_INTEGRATION_MIN_WIDTH),
    height: Math.max(bounds.height, TERMINAL_INTEGRATION_MIN_HEIGHT),
  });
}

export {
  closeCurrentTerminalIntegrationWin,
  getCurrentTerminalIntegrationWin,
  getCurrentTerminalIntegrationWinBounds,
  getReusableTerminalIntegrationWin,
  isCurrentTerminalIntegrationWinMaximized,
  minimizeCurrentTerminalIntegrationWin,
  openTerminalIntegrationWin,
  setCurrentTerminalIntegrationWinBounds,
  toggleMaximizeCurrentTerminalIntegrationWin,
};
