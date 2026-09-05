// info Async 独立窗口统一工厂（对齐 Async 仓库 createAppWindow 设计）
// info 所有 async 独立窗口（agent/editor 布局窗口、独立浏览器窗口、独立终端窗口）均经此创建
// info 窗口身份通过 URL query 参数 asyncWinId 传递给渲染层，nodeServer 调用凭此定位窗口
// info 每 host 维度复用：同 host 同 kind(+surface) 已有存活窗口时聚焦，否则新建

import { BrowserWindow, screen, type Rectangle } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PreloadPath } from '../../../main';
import { appPath, isDevelopment } from '../../../config/config';

/** async 独立窗口 surface 类型（URL 参数取值） */
export type AsyncWindowSurface = 'agent' | 'editor' | 'browser';

/** async 独立窗口种类 */
export type AsyncWindowKind = 'host' | 'layout' | 'browser' | 'terminal';

/** async 窗口注册表条目 */
interface AsyncWindowEntry {
  /** 窗口实例 */
  win: BrowserWindow;
  /** 窗口唯一 id（与 URL query asyncWinId 一致） */
  asyncWinId: string;
  /** 窗口种类 */
  kind: AsyncWindowKind;
  /** 布局 surface（仅 layout/browser 窗口有值） */
  surface: AsyncWindowSurface | null;
  /** 宿主窗口 asyncWinId（host 窗口为自身 id） */
  hostAsyncWinId: string;
}

/** async 窗口最小尺寸 */
const ASYNC_WIN_MIN_WIDTH = 900;
const ASYNC_WIN_MIN_HEIGHT = 600;

/** 窗口注册表（asyncWinId → 条目） */
const entriesByAsyncId = new Map<string, AsyncWindowEntry>();

/** 每 host 子窗口索引（hostAsyncWinId → 子窗口 key → asyncWinId） */
const childIdsByHost = new Map<string, Map<string, string>>();

/** 子窗口复用 key：layout 按 surface 区分，其余按 kind 区分 */
const resolveChildKey = (
  kind: AsyncWindowKind,
  surface: AsyncWindowSurface | null,
): string => (kind === 'layout' ? `layout:${surface ?? ''}` : kind);

/** ide 页面基地址（与 createIdeUrl 保持一致） */
const createIdeBaseUrl = (): string =>
  isDevelopment
    ? `http://127.0.0.1:${process.env.PORT || 3000}/packages/ide/ide.html`
    : `file://${path.resolve(
        appPath,
        'dist-electron/renderer/packages/ide',
        'ide.html',
      )}`;

/** 窗口标题按种类与 surface 区分 */
const resolveWindowTitle = (
  kind: AsyncWindowKind,
  surface: AsyncWindowSurface | null,
): string => {
  if (kind === 'browser') return 'Async 浏览器';
  if (kind === 'terminal') return 'Async 终端';
  if (surface === 'editor') return 'Async Editor';
  return 'Async Agent';
};

/**
 * 构建 async 窗口加载地址：query 承载 surface/标志/窗口身份，hash 固定路由到 /async
 */
const createAsyncWindowUrl = (opts: {
  asyncWinId: string;
  surface?: AsyncWindowSurface;
  blank?: boolean;
  extraParams?: Record<string, string>;
}): string => {
  const url = new URL(createIdeBaseUrl());
  if (opts.blank) {
    url.searchParams.set('blank', '1');
  }
  if (opts.surface) {
    url.searchParams.set('surface', opts.surface);
  }
  url.searchParams.set('asyncWinId', opts.asyncWinId);
  for (const [key, value] of Object.entries(opts.extraParams ?? {})) {
    url.searchParams.set(key, value);
  }
  url.hash = '#/async';
  return url.toString();
};

/** 在主显示器工作区内居中计算窗口尺寸与位置 */
const resolveCenteredBounds = (): Rectangle => {
  const { workArea } = screen.getPrimaryDisplay();
  const width = Math.min(1600, workArea.width);
  const height = Math.min(1000, workArea.height);
  return {
    width,
    height,
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2),
  };
};

/** 判断注册表条目窗口是否存活 */
const isEntryAlive = (entry: AsyncWindowEntry | undefined): boolean =>
  !!entry && !entry.win.isDestroyed();

/** 按 host + 子窗口 key 查找存活子窗口条目 */
const findChildEntry = (
  hostAsyncWinId: string,
  childKey: string,
): AsyncWindowEntry | undefined => {
  const childId = childIdsByHost.get(hostAsyncWinId)?.get(childKey);
  if (!childId) {
    return undefined;
  }
  const entry = entriesByAsyncId.get(childId);
  return isEntryAlive(entry) ? entry : undefined;
};

/** 登记子窗口到 host 索引 */
const bindChildToHost = (
  hostAsyncWinId: string,
  childKey: string,
  asyncWinId: string,
): void => {
  let children = childIdsByHost.get(hostAsyncWinId);
  if (!children) {
    children = new Map<string, string>();
    childIdsByHost.set(hostAsyncWinId, children);
  }
  children.set(childKey, asyncWinId);
};

/** 窗口关闭时清理注册表与 host 索引 */
const cleanupEntry = (entry: AsyncWindowEntry): void => {
  entriesByAsyncId.delete(entry.asyncWinId);
  const childKey = resolveChildKey(entry.kind, entry.surface);
  const children = childIdsByHost.get(entry.hostAsyncWinId);
  if (children?.get(childKey) === entry.asyncWinId) {
    children.delete(childKey);
    if (children.size === 0) {
      childIdsByHost.delete(entry.hostAsyncWinId);
    }
  }
};

/** 注册宿主 ide 窗口（宿主自身身份，供 nodeServer 按窗口定位） */
export const registerAsyncHostWindow = (win: BrowserWindow): string => {
  const asyncWinId = randomUUID();
  entriesByAsyncId.set(asyncWinId, {
    win,
    asyncWinId,
    kind: 'host',
    surface: null,
    hostAsyncWinId: asyncWinId,
  });
  win.once('closed', () => {
    entriesByAsyncId.delete(asyncWinId);
    childIdsByHost.delete(asyncWinId);
  });
  return asyncWinId;
};

/** 创建 async 独立窗口（统一窗口工厂） */
const createAsyncWindow = (opts: {
  kind: AsyncWindowKind;
  surface: AsyncWindowSurface | null;
  hostAsyncWinId: string;
  blank?: boolean;
  extraParams?: Record<string, string>;
}): AsyncWindowEntry => {
  const asyncWinId = randomUUID();
  const win = new BrowserWindow({
    title: resolveWindowTitle(opts.kind, opts.surface),
    show: false,
    ...resolveCenteredBounds(),
    minWidth: ASYNC_WIN_MIN_WIDTH,
    minHeight: ASYNC_WIN_MIN_HEIGHT,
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

  const entry: AsyncWindowEntry = {
    win,
    asyncWinId,
    kind: opts.kind,
    surface: opts.surface,
    hostAsyncWinId: opts.hostAsyncWinId,
  };
  entriesByAsyncId.set(asyncWinId, entry);
  win.once('closed', () => cleanupEntry(entry));

  win.loadURL(
    createAsyncWindowUrl({
      asyncWinId,
      surface: opts.surface ?? undefined,
      blank: opts.blank,
      extraParams: opts.extraParams,
    }),
  );
  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });
  return entry;
};

/** 已存活窗口置前聚焦（最小化先还原） */
const focusEntry = (entry: AsyncWindowEntry): void => {
  if (entry.win.isMinimized()) {
    entry.win.restore();
  }
  entry.win.show();
  entry.win.focus();
};

/**
 * 打开或聚焦指定子窗口 key 的独立窗口：已有存活窗口则聚焦，否则新建并登记
 */
const openOrFocusWindow = (opts: {
  kind: AsyncWindowKind;
  surface: AsyncWindowSurface | null;
  hostAsyncWinId: string;
  blank?: boolean;
  extraParams?: Record<string, string>;
}): 'focused' | 'created' => {
  const childKey = resolveChildKey(opts.kind, opts.surface);
  const existing = findChildEntry(opts.hostAsyncWinId, childKey);
  if (existing) {
    focusEntry(existing);
    return 'focused';
  }
  const created = createAsyncWindow({
    kind: opts.kind,
    surface: opts.surface,
    hostAsyncWinId: opts.hostAsyncWinId,
    blank: opts.blank,
    extraParams: opts.extraParams,
  });
  bindChildToHost(opts.hostAsyncWinId, childKey, created.asyncWinId);
  return 'created';
};

/** 新建空白 agent 布局窗口（对应 app:newWindow） */
export const newAsyncAgentWindow = (hostAsyncWinId: string): 'focused' | 'created' =>
  openOrFocusWindow({ kind: 'layout', surface: 'agent', hostAsyncWinId, blank: true });

/** 新建空白 editor 布局窗口（对应 app:newEditorWindow） */
export const newAsyncEditorWindow = (hostAsyncWinId: string): 'focused' | 'created' =>
  openOrFocusWindow({ kind: 'layout', surface: 'editor', hostAsyncWinId, blank: true });

/** 打开或聚焦布局 surface 窗口（对应 app:openOrFocusWindowSurface，排除调用方自身） */
export const openOrFocusAsyncSurfaceWindow = (
  surface: AsyncWindowSurface,
  hostAsyncWinId: string,
  excludeAsyncWinId?: string,
): 'focused' | 'created' => {
  const childKey = `layout:${surface}`;
  const existing = findChildEntry(hostAsyncWinId, childKey);
  if (existing && existing.asyncWinId !== excludeAsyncWinId) {
    focusEntry(existing);
    return 'focused';
  }
  if (existing) {
    // info 命中的是调用方自身（对齐 Async exclude-self 语义）：跳过聚焦，新建同 surface 窗口
    const created = createAsyncWindow({ kind: 'layout', surface, hostAsyncWinId });
    bindChildToHost(hostAsyncWinId, childKey, created.asyncWinId);
    return 'created';
  }
  return openOrFocusWindow({ kind: 'layout', surface, hostAsyncWinId });
};

/** 查询同 host 同 surface 布局窗口是否存在（排除调用方自身） */
export const hasAsyncSurfaceWindow = (
  surface: AsyncWindowSurface,
  hostAsyncWinId: string,
  excludeAsyncWinId?: string,
): boolean => {
  const existing = findChildEntry(hostAsyncWinId, `layout:${surface}`);
  return (
    !!existing &&
    existing.surface === surface &&
    existing.asyncWinId !== excludeAsyncWinId
  );
};

/** 打开独立浏览器窗口（对应 browser:openWindow，surface=browser + browserWindow=1） */
export const openAsyncBrowserWindow = (hostAsyncWinId: string): 'focused' | 'created' =>
  openOrFocusWindow({
    kind: 'browser',
    surface: 'browser',
    hostAsyncWinId,
    blank: true,
    extraParams: { browserWindow: '1' },
  });

/** 打开独立终端窗口（对应 terminalWindow:open，surface=agent + terminalWindow=1） */
export const openAsyncTerminalWindow = (
  hostAsyncWinId: string,
  startPage?: boolean,
): 'focused' | 'created' =>
  openOrFocusWindow({
    kind: 'terminal',
    surface: 'agent',
    hostAsyncWinId,
    blank: true,
    extraParams: {
      terminalWindow: '1',
      ...(startPage ? { startPage: '1' } : {}),
    },
  });

/** 按 asyncWinId 获取存活窗口实例 */
export const getAsyncWindowById = (asyncWinId: string): BrowserWindow | null => {
  const entry = entriesByAsyncId.get(asyncWinId);
  if (!entry || entry.win.isDestroyed()) {
    return null;
  }
  return entry.win;
};

/** 按 asyncWinId 解析其宿主窗口 id（host 窗口返回自身 id，未知返回 null） */
export const resolveAsyncWindowHostId = (asyncWinId: string): string | null => {
  const entry = entriesByAsyncId.get(asyncWinId);
  if (!entry || entry.win.isDestroyed()) {
    return null;
  }
  return entry.hostAsyncWinId;
};

/** 广播消息到全部存活的 async 窗口（插件变更等跨窗口刷新） */
export const broadcastToAsyncWindows = (channel: string, payload?: unknown): void => {
  for (const entry of entriesByAsyncId.values()) {
    if (!entry.win.isDestroyed()) {
      entry.win.webContents.send(channel, payload);
    }
  }
};

/** 按宿主 + 种子查找存活的子窗口实例（供控制命令推送等跨窗口联动） */
export const getAsyncChildWindow = (
  hostAsyncWinId: string,
  kind: AsyncWindowKind,
): BrowserWindow | null => {
  const childKey = kind === 'layout' ? '' : kind;
  if (!childKey) {
    return null;
  }
  const entry = findChildEntry(hostAsyncWinId, childKey);
  return isEntryAlive(entry) ? (entry as AsyncWindowEntry).win : null;
};

/** 判定给定 webContents id 是否为 async 独立浏览器窗口的宿主页面（webview 嵌入层） */
export const isAsyncBrowserEmbedder = (webContentsId: number): boolean => {
  for (const entry of entriesByAsyncId.values()) {
    if (
      entry.kind === 'browser' &&
      !entry.win.isDestroyed() &&
      entry.win.webContents.id === webContentsId
    ) {
      return true;
    }
  }
  return false;
};
