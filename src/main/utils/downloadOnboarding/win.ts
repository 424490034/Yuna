import { BrowserWindow, ipcMain, nativeTheme, screen } from 'electron';
import path from 'node:path';
import { DownloadOnboardingPath, PreloadPath } from '../../main';
import { appPath, isDevelopment } from '../../config/config';
import { IpcMainKey } from '../../consts';
import { normalizeDownloadOnboardingCompletion } from '../../../shared/download/onboarding';
import type { DownloadOnboardingCompletion } from '../../../shared/download/onboarding';
import { store } from '../nodeServer/store/basicsModel';
import type { DownloadOnboardingKeyValueStore } from './state';
import { writeDownloadOnboardingCompletion } from './state';
import { resolveOnboardingWindowSpec } from './windowSpec';

/** 引导窗口操作结果 */
export interface DownloadOnboardingResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** 打开引导窗口的回调 */
export interface OpenDownloadOnboardingOptions {
  /** 完成引导后进入主窗口 */
  onCompleted: () => void;
  /** 拒绝或关闭后进入主窗口 */
  onDismissed: () => void;
}

/** 当前引导会话 */
interface OnboardingSession {
  /** 窗口实例 */
  window: BrowserWindow;
  /** 是否已结束 */
  settled: boolean;
  /** 完成回调 */
  onCompleted: () => void;
  /** 拒绝回调 */
  onDismissed: () => void;
}

/** 当前引导窗口 */
let onboardingWindow: BrowserWindow | null = null;

/** 当前引导会话 */
let activeSession: OnboardingSession | null = null;

/** IPC 是否已注册 */
let ipcRegistered = false;

/** 引导窗口图标路径 */
const onboardingIconPath = path.join(
  appPath,
  isDevelopment
    ? process.platform === 'win32'
      ? './assets/icon.ico'
      : './assets/icon.png'
    : process.platform === 'win32'
      ? '../assets/icon.ico'
      : '../assets/icon.png',
);

/**
 * 结束当前引导会话
 * @param session 会话
 * @param completed 是否完成引导
 */
const finishSession = (
  session: OnboardingSession,
  completed: boolean,
): void => {
  if (session.settled) {
    return;
  }
  session.settled = true;
  if (activeSession === session) {
    activeSession = null;
  }
  if (onboardingWindow === session.window) {
    onboardingWindow = null;
  }
  // info 先拉起主窗口再关闭引导窗口，避免 window-all-closed 提前退出应用
  if (completed) {
    session.onCompleted();
  } else {
    session.onDismissed();
  }
  if (!session.window.isDestroyed()) {
    session.window.close();
  }
};

/**
 * 校验当前事件是否来自引导窗口
 * @param sender 事件发送方
 * @returns 窗口实例
 */
const getSenderWindow = (
  sender: Electron.WebContents,
): BrowserWindow | null => {
  if (!onboardingWindow || sender !== onboardingWindow.webContents) {
    return null;
  }
  return onboardingWindow;
};

/**
 * 处理引导完成请求
 * @param sender 事件发送方
 * @param payload 引导记录
 * @returns 处理结果
 */
const handleComplete = (
  sender: Electron.WebContents,
  payload: unknown,
): DownloadOnboardingResult => {
  const window = getSenderWindow(sender);
  if (!window || !activeSession) {
    return { ok: false, error: 'unknown-window' };
  }
  const completion: DownloadOnboardingCompletion | null =
    normalizeDownloadOnboardingCompletion(payload);
  if (!completion) {
    return { ok: false, error: 'invalid-payload' };
  }
  try {
    writeDownloadOnboardingCompletion(
      store as DownloadOnboardingKeyValueStore,
      completion,
    );
  } catch {
    return { ok: false, error: 'persist-failed' };
  }
  finishSession(activeSession, true);
  return { ok: true };
};

/**
 * 处理引导拒绝请求
 * @param sender 事件发送方
 * @returns 处理结果
 */
const handleDismiss = (
  sender: Electron.WebContents,
): DownloadOnboardingResult => {
  if (!getSenderWindow(sender) || !activeSession) {
    return { ok: false, error: 'unknown-window' };
  }
  finishSession(activeSession, false);
  return { ok: true };
};

/**
 * 注册引导窗口 IPC（进程内只注册一次）
 */
const ensureIpcRegistered = (): void => {
  if (ipcRegistered) {
    return;
  }
  ipcRegistered = true;
  ipcMain.handle(
    IpcMainKey.DownloadOnboardingComplete,
    (event, payload: unknown) => handleComplete(event.sender, payload),
  );
  ipcMain.handle(IpcMainKey.DownloadOnboardingDismiss, (event) =>
    handleDismiss(event.sender),
  );
};

/**
 * 打开首次启动引导窗口
 * @param options 完成与关闭回调
 * @returns 引导窗口实例
 */
export const openDownloadOnboardingWindow = (
  options: OpenDownloadOnboardingOptions,
): BrowserWindow => {
  if (onboardingWindow && !onboardingWindow.isDestroyed()) {
    onboardingWindow.show();
    onboardingWindow.focus();
    return onboardingWindow;
  }
  ensureIpcRegistered();
  const display = screen.getPrimaryDisplay();
  const spec = resolveOnboardingWindowSpec({
    workAreaWidth: display.workAreaSize.width,
    workAreaHeight: display.workAreaSize.height,
    dark: nativeTheme.shouldUseDarkColors,
  });
  const window = new BrowserWindow({
    width: spec.width,
    height: spec.height,
    minWidth: spec.minWidth,
    minHeight: spec.minHeight,
    show: false,
    center: true,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    title: 'Yuna',
    icon: onboardingIconPath,
    backgroundColor: spec.backgroundColor,
    autoHideMenuBar: true,
    webPreferences: {
      webSecurity: true,
      devTools: isDevelopment,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      preload: PreloadPath,
    },
  });
  onboardingWindow = window;
  const session: OnboardingSession = {
    window,
    settled: false,
    onCompleted: options.onCompleted,
    onDismissed: options.onDismissed,
  };
  activeSession = session;
  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) {
      window.show();
      window.focus();
    }
  });
  window.on('closed', () => {
    finishSession(session, false);
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on(
    'did-fail-load',
    (_event, _code, _description, _url, isMainFrame) => {
      if (isMainFrame) {
        finishSession(session, false);
      }
    },
  );
  window.loadURL(DownloadOnboardingPath);
  return window;
};
