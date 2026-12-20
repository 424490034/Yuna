/**
 * ideEditorWindow — 拖出编辑器到新窗口的 IPC（window:createEditorWindow）。
 *
 * 官方语义（editorTabsControl.maybeCreateAuxiliaryEditorPartAt + editorActions.Move/Copy）：
 * - 新窗以「单组 + 指定文档」轻量布局启动，query 携带文档列表与 move/copy 标记；
 * - 窗口位置由渲染层判定（释放点 - 拖拽影像偏移），主进程只负责创建并加载；
 * - 最小尺寸沿用 IDE 窗口既有常量（900×600）。
 */

import { BrowserWindow, ipcMain, nativeTheme } from 'electron';
import path from 'node:path';
import { PreloadPath } from '../../../main';
import { appPath, isDevelopment } from '../../../config/config';
import { IpcMainKey, StoreStorageKey } from '../../../consts';
import { settingsStore } from '../../nodeServer/server/ideAsync/settingsRpc';
import { attachPreventUnloadConfirm, registerYunaHostWindow } from './yunaAppWindow';
import { BOOT_ANIM_URL_PARAM } from './bootAnimGate';
import { resolveIdePackagePageUrl, waitForIdePageOrigin } from './idePageUrl';

/** 拖出窗口 IPC 通道名（与 IpcMainKey 枚举同口径，避免多处字面量） */
export const IDE_EDITOR_WINDOW_CREATE_CHANNEL = IpcMainKey.IdeEditorWindowCreate;

/** 拖出新窗入参（渲染层 dragOutWindow 判定后提交） */
export interface EditorWindowCreateParams {
  /** 新窗屏幕位置 x */
  x: number;
  /** 新窗屏幕位置 y */
  y: number;
  /** move（旧窗关闭文档）语义；false 为 copy（旧窗保留） */
  move: boolean;
  /** 待打开文档（工作区相对路径列表） */
  relPaths: string[];
  /** 工作区根路径（新窗挂载同一工作区） */
  workspaceRoot?: string;
}

/** 拖出编辑器窗最小尺寸（与既有 IDE 窗一致） */
const EDITOR_WIN_MIN_WIDTH = 900;
const EDITOR_WIN_MIN_HEIGHT = 600;

/** 拖出编辑器窗初始尺寸 */
const EDITOR_WIN_DEFAULT_WIDTH = 1024;
const EDITOR_WIN_DEFAULT_HEIGHT = 768;

/** 读取持久化设置中的 UI 外观域（与既有 IDE 窗同口径口径） */
const readIdeUiSettings = (): Record<string, unknown> => {
  try {
    const stored = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
      | { ui?: Record<string, unknown> }
      | undefined;
    return stored?.ui ?? {};
  } catch {
    return {};
  }
};

/** 解析窗口初始配色方案（设置跟随 system 时取系统深浅色） */
const resolveWindowScheme = (): 'light' | 'dark' => {
  const raw = readIdeUiSettings().colorMode;
  if (raw === 'light' || raw === 'dark') {
    return raw;
  }
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
};

/**
 * 创建拖出编辑器窗口：单组轻量布局 + query 携带文档与 move/copy 标记。
 * 返回新窗 id（渲染层可用于后续关闭联动）。
 */
export function createEditorWindow(params: EditorWindowCreateParams): number {
  const scheme = resolveWindowScheme();
  const win = new BrowserWindow({
    title: 'coding agent',
    icon: path.join(appPath, isDevelopment ? './assets/ide.png' : '../assets/ide.png'),
    show: false,
    x: Math.max(0, Math.round(params.x)),
    y: Math.max(0, Math.round(params.y)),
    width: EDITOR_WIN_DEFAULT_WIDTH,
    height: EDITOR_WIN_DEFAULT_HEIGHT,
    minWidth: EDITOR_WIN_MIN_WIDTH,
    minHeight: EDITOR_WIN_MIN_HEIGHT,
    frame: false,
    resizable: true,
    movable: true,
    backgroundColor: scheme === 'dark' ? '#11171c' : '#e8edf5',
    webPreferences: {
      webSecurity: true,
      devTools: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: true,
      // info 拖出编辑器窗口后台遮挡时保持 RPC 实时性，与 IDE 主窗相同禁用节流
      backgroundThrottling: false,
      preload: PreloadPath,
    },
  });
  // info 注册宿主窗口身份并挂载关闭确认（与既有 IDE 窗同链路）
  const yunaWinId = registerYunaHostWindow(win);
  attachPreventUnloadConfirm(win);
  // 页面地址：统一走 HTTP（dev 走 Vite，打包态走 nodeServer 静态托管，与既有 IDE 窗同口径）
  const baseUrl = resolveIdePackagePageUrl('ide');
  const url = new URL(baseUrl);
  url.searchParams.set('yunaWinId', yunaWinId);
  url.searchParams.set('editorWindow', '1');
  url.searchParams.set('editorDocs', JSON.stringify(params.relPaths));
  url.searchParams.set('editorMove', params.move ? '1' : '0');
  if (params.workspaceRoot) {
    url.searchParams.set('projectPath', params.workspaceRoot);
  }
  // info 拖出窗不播放开机动画
  url.searchParams.set(BOOT_ANIM_URL_PARAM, '0');
  // info 打包态页面由 nodeServer 提供：先等服务就绪再加载，避免首次加载落到错误页
  void (async () => {
    await waitForIdePageOrigin();
    if (!win.isDestroyed()) {
      await win.loadURL(url.toString());
    }
  })().catch(() => undefined);
  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });
  return win.id;
}

/** 注册 IPC：window:createEditorWindow（渲染层 invoke；模块自注册不侵入既有 IPC 装配） */
export function registerEditorWindowIpc(): void {
  ipcMain.handle(IDE_EDITOR_WINDOW_CREATE_CHANNEL, async (_event, params: EditorWindowCreateParams) => {
    return createEditorWindow(params);
  });
}
