import { BrowserWindow } from 'electron';
import path from 'node:path';
import { EdgeBrowserPath, PreloadPath } from '../../../main';
import { appPath, isDevelopment } from '../../../config/config';
import { registerYunaEdgeBrowserWindow } from '../ide/yunaAppWindow';

export interface EdgeWindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 打开 Edge 窗口的参数 */
export interface EdgeWindowOpenOptions {
  /** 初始页面地址（未开窗时作为首个标签页；已开窗时新建标签页打开） */
  url?: string;
  /** 调用方窗口 yunaWinId（宿主归属；缺失时 Edge 窗口自成一档） */
  hostYunaWinId?: string;
}

const EDGE_BROWSER_MIN_WIDTH = 900;
const EDGE_BROWSER_MIN_HEIGHT = 600;
const EDGE_BROWSER_MAX_WIDTH = 10000;
const EDGE_BROWSER_MAX_HEIGHT = 10000;

const edgeBrowserWins = new Set<BrowserWindow>();

// Edge 浏览器窗口图标路径
const edgeBrowserIconPath = path.join(
  appPath,
  isDevelopment ? './assets/browser.png' : '../assets/browser.png',
);

/** 创建 Edge 浏览器窗口（登记 yuna 身份；可用初始 URL 作为首个标签页） */
function createEdgeBrowserWin(
  options: EdgeWindowOpenOptions = {},
): BrowserWindow {
  const edgeBrowserWin = new BrowserWindow({
    title: 'Yuna Edge 浏览器',
    icon: edgeBrowserIconPath,
    show: false,
    width: 1200,
    height: 800,
    minWidth: EDGE_BROWSER_MIN_WIDTH,
    minHeight: EDGE_BROWSER_MIN_HEIGHT,
    frame: false,
    resizable: true,
    movable: true,
    backgroundColor: '#111111',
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

  edgeBrowserWins.add(edgeBrowserWin);
  // info 登记 yuna 身份：URL 带 yunaWinId，渲染层侧栏 chat:send 才能反查到本窗口
  const binding = registerYunaEdgeBrowserWindow(
    edgeBrowserWin,
    options.hostYunaWinId,
    EdgeBrowserPath,
  );
  const initialUrl = options.url?.trim();
  const loadUrl = initialUrl
    ? `${binding.url}${
        binding.url.includes('?') ? '&' : '?'
      }edgeInitialUrl=${encodeURIComponent(initialUrl)}`
    : binding.url;
  edgeBrowserWin.loadURL(loadUrl);
  edgeBrowserWin.once('ready-to-show', () => {
    edgeBrowserWin.show();
    edgeBrowserWin.focus();
  });
  edgeBrowserWin.on('closed', () => {
    edgeBrowserWins.delete(edgeBrowserWin);
  });
  // info 重放该窗口已持久化的会话配置（UA/语言/请求头/代理/追踪拦截）
  void import('../../aiRuntime/ide/browser/edgeBrowserConfig')
    .then((m) => m.replayPersistedEdgeBrowserConfig())
    .catch(() => undefined);

  return edgeBrowserWin;
}

/** 打开 Edge 浏览器窗口（单例复用：已开窗时置前聚焦，带 URL 则在其中新建标签页） */
function openEdgeBrowserWin(
  options: EdgeWindowOpenOptions = {},
): BrowserWindow {
  for (const win of edgeBrowserWins) {
    if (win.isDestroyed()) {
      continue;
    }
    if (win.isMinimized()) {
      win.restore();
    }
    win.show();
    win.focus();
    const targetUrl = options.url?.trim();
    if (targetUrl) {
      // info 已开窗：后台新建标签页打开目标（不夺走用户当前正在浏览的标签页）
      // info 目标与 AI navigate 同一归一规则（裸域名补 https、纯文本走搜索）
      void import('../../aiRuntime/agents/edge/edgeIpc/edgeIpcBridge')
        .then(async ({ getEdgeIpcBridge }) => {
          const { normalizeEdgeNavigateTarget } = await import(
            '../../aiRuntime/ide/browser/edgeBrowserControl'
          );
          await getEdgeIpcBridge().createTab(
            normalizeEdgeNavigateTarget(targetUrl),
            true,
          );
        })
        .catch(() => undefined);
    }
    return win;
  }
  return createEdgeBrowserWin(options);
}

/** 获取当前调用方 Edge 浏览器窗口 */
function getCurrentEdgeBrowserWin(webContents: Electron.WebContents): BrowserWindow | null {
  const targetWindow = BrowserWindow.fromWebContents(webContents);

  if (
    !targetWindow ||
    targetWindow.isDestroyed() ||
    !edgeBrowserWins.has(targetWindow)
  ) {
    return null;
  }

  return targetWindow;
}

/** 获取任一存活的 Edge 浏览器窗口（主进程原生视图宿主用，通常只有一个） */
function getEdgeBrowserWin(): BrowserWindow | undefined {
  for (const win of edgeBrowserWins) {
    if (!win.isDestroyed()) {
      return win;
    }
  }
  return undefined;
}

/** 判断 Edge 窗口边界是否有效 */
function isValidEdgeWindowBounds(bounds: EdgeWindowBounds): boolean {
  return (
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y) &&
    Number.isFinite(bounds.width) &&
    Number.isFinite(bounds.height) &&
    bounds.width >= EDGE_BROWSER_MIN_WIDTH &&
    bounds.height >= EDGE_BROWSER_MIN_HEIGHT &&
    bounds.width <= EDGE_BROWSER_MAX_WIDTH &&
    bounds.height <= EDGE_BROWSER_MAX_HEIGHT
  );
}

/** 最小化当前 Edge 浏览器窗口 */
function minimizeCurrentEdgeBrowserWin(webContents: Electron.WebContents): void {
  getCurrentEdgeBrowserWin(webContents)?.minimize();
}

/** 切换当前 Edge 浏览器窗口最大化状态 */
function toggleMaximizeCurrentEdgeBrowserWin(webContents: Electron.WebContents): boolean {
  const targetWindow = getCurrentEdgeBrowserWin(webContents);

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

/** 关闭当前 Edge 浏览器窗口 */
function closeCurrentEdgeBrowserWin(webContents: Electron.WebContents): void {
  getCurrentEdgeBrowserWin(webContents)?.close();
}

/** 获取当前 Edge 浏览器窗口最大化状态 */
function isCurrentEdgeBrowserWinMaximized(webContents: Electron.WebContents): boolean {
  return getCurrentEdgeBrowserWin(webContents)?.isMaximized() ?? false;
}

/** 获取当前 Edge 浏览器窗口边界 */
function getCurrentEdgeBrowserWinBounds(webContents: Electron.WebContents): EdgeWindowBounds | null {
  return getCurrentEdgeBrowserWin(webContents)?.getBounds() ?? null;
}

/** 设置当前 Edge 浏览器窗口边界 */
function setCurrentEdgeBrowserWinBounds(
  webContents: Electron.WebContents,
  bounds: EdgeWindowBounds,
): void {
  const targetWindow = getCurrentEdgeBrowserWin(webContents);

  if (
    !targetWindow ||
    targetWindow.isMaximized() ||
    !isValidEdgeWindowBounds(bounds)
  ) {
    return;
  }

  targetWindow.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: Math.max(bounds.width, EDGE_BROWSER_MIN_WIDTH),
    height: Math.max(bounds.height, EDGE_BROWSER_MIN_HEIGHT),
  });
}

export {
  closeCurrentEdgeBrowserWin,
  getCurrentEdgeBrowserWinBounds,
  getEdgeBrowserWin,
  isCurrentEdgeBrowserWinMaximized,
  minimizeCurrentEdgeBrowserWin,
  openEdgeBrowserWin,
  setCurrentEdgeBrowserWinBounds,
  toggleMaximizeCurrentEdgeBrowserWin,
};
