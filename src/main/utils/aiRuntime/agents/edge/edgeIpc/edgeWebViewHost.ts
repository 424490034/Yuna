// info edgeWebViewHost：WebContentsView 内核切换 PoC（对齐 VS Code browserView.ts 方案）
// info 定位：主进程接管 webview 的 webContents，包装为 WebContentsView 挂到 Edge 窗口 contentView；
// info 渲染层容器 bounds 变化时经 edge:set-view-bounds 上报，本模块同步 setBounds + setVisible。
// info 好处（相对 <webview> 标签）：主进程直接持有视图（无焦点路由 hack）、原生 Input 域（可删键盘
// info 翻译层）、capturePage 后台截图、findInPage 等新 API、webviewTag 弃用方向的官方替代。

import { BrowserWindow, WebContentsView, webContents } from 'electron';
import { ipcMain } from 'electron';
import { aiLogger } from '../../../../logger';

// info 单个宿主条目：WebContentsView + 当前挂载窗口
interface WebViewHostEntry {
  readonly view: WebContentsView;
  // info 当前挂载的窗口（跨窗口移动时 removeChildView + addChildView）
  currentWindow: BrowserWindow | undefined;
  // info 期望可见态（visible 请求在 layout 前暂存，避免视图闪现在 (0,0)）
  wantsVisible: boolean;
  // info 是否已完成首次 layout（bounds 同步）
  hasBeenLaidOut: boolean;
}

// info tabId → 宿主条目
const hostEntries = new Map<string, WebViewHostEntry>();
// info webContentsId → tabId（destroyed 清理反查）
const tabIdByContentsId = new Map<number, string>();

// info 控制通道 handler 注册标志（与 edgeIpcControlHandler 同模式幂等）
let boundsHandlerRegistered = false;

// info 取宿主窗口：优先从 webContents 反查 BrowserWindow
function ownerWindowOf(webContentsId: number): BrowserWindow | undefined {
  const wc = webContents.fromId(webContentsId);
  if (!wc || wc.isDestroyed()) {
    return undefined;
  }
  const win = BrowserWindow.fromWebContents(wc);
  return win && !win.isDestroyed() ? win : undefined;
}

// info 幂等获取或创建宿主条目：new WebContentsView({ webContents }) 接管既有 webContents
function getOrCreateEntry(tabId: string, webContentsId: number): WebViewHostEntry | undefined {
  const existing = hostEntries.get(tabId);
  if (existing) {
    return existing;
  }
  const wc = webContents.fromId(webContentsId);
  if (!wc || wc.isDestroyed()) {
    aiLogger.warn(`[EdgeWebViewHost] webContents ${webContentsId} 不存在或已销毁`);
    return undefined;
  }
  try {
    // info Electron 支持接管既有 webContents（webContents 选项传入时不创建新 renderer）
    const view = new WebContentsView({ webContents: wc });
    // info 初始 bounds 屏内默认值（VS Code：1024x768，部分 OS 在屏外不开始渲染）
    view.setBounds({ x: 0, y: 0, width: 1024, height: 768 });
    view.setBackgroundColor('#FFFFFF');
    // info 初始隐藏：等首次 bounds 上报后再显示，避免闪现在 (0,0)
    view.setVisible(false);

    const entry: WebViewHostEntry = {
      view,
      currentWindow: undefined,
      wantsVisible: false,
      hasBeenLaidOut: false,
    };
    hostEntries.set(tabId, entry);
    tabIdByContentsId.set(webContentsId, tabId);

    // info webContents 销毁（tab 关闭/渲染进程崩溃）时同步清理宿主
    wc.once('destroyed', () => {
      releaseEntry(tabId);
    });

    aiLogger.info(`[EdgeWebViewHost] 托管视图: tabId=${tabId}, webContentsId=${webContentsId}`);
    return entry;
  } catch (err) {
    aiLogger.warn(
      `[EdgeWebViewHost] 创建 WebContentsView 失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return undefined;
  }
}

// info 释放宿主条目：从窗口摘除视图（视图销毁由 webContents 生命周期驱动，不在此 close）
function releaseEntry(tabId: string): void {
  const entry = hostEntries.get(tabId);
  if (!entry) {
    return;
  }
  try {
    if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
      entry.currentWindow.contentView.removeChildView(entry.view);
    }
  } catch {
    /* 视图可能已随 webContents 销毁 */
  }
  hostEntries.delete(tabId);
  for (const [contentsId, tid] of Array.from(tabIdByContentsId)) {
    if (tid === tabId) {
      tabIdByContentsId.delete(contentsId);
    }
  }
  aiLogger.info(`[EdgeWebViewHost] 释放视图: tabId=${tabId}`);
}

// info 同步 bounds 与可见态（对齐 VS Code layout：隐藏时归还焦点、未 layout 不显示）
function applyBounds(
  tabId: string,
  webContentsId: number,
  bounds: { x: number; y: number; width: number; height: number },
  visible: boolean,
): void {
  const entry = getOrCreateEntry(tabId, webContentsId);
  if (!entry) {
    return;
  }
  const win = ownerWindowOf(webContentsId);
  if (!win) {
    return;
  }

  // info 跨窗口迁移（当前仅单 Edge 窗口场景，防御性支持）：摘旧窗口 → 挂新窗口
  if (entry.currentWindow !== win) {
    if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
      entry.currentWindow.contentView.removeChildView(entry.view);
    }
    win.contentView.addChildView(entry.view);
    entry.currentWindow = win;
    aiLogger.info(`[EdgeWebViewHost] 挂载到窗口: tabId=${tabId}, windowId=${win.id}`);
  }

  // info 坐标系：渲染层 getBoundingClientRect 相对渲染视口（DIP），渲染层铺满窗口内容区时
  // info 与 contentView 坐标一致；本项目 Edge 窗口宿主 zoom 固定 1（无工作台缩放），直接取整使用
  entry.view.setBounds({
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  });
  entry.hasBeenLaidOut = true;

  // info 可见态：仅已 layout 才允许显示（避免错误位置闪现）；隐藏时归还焦点到窗口
  entry.wantsVisible = visible;
  if (visible) {
    if (!entry.view.getVisible()) {
      entry.view.setVisible(true);
    }
  } else {
    if (entry.view.webContents.isFocused()) {
      win.webContents.focus();
    }
    entry.view.setVisible(false);
  }
}

// info 注册控制通道：edge:set-view-bounds（渲染层容器 bounds 上报）
export function ensureWebViewHostHandler(): void {
  if (boundsHandlerRegistered) {
    return;
  }
  boundsHandlerRegistered = true;

  // info 渲染层 EdgeWebView 容器 bounds 变化（首报/ResizeObserver/浮层遮罩）时同步视图
  ipcMain.on(
    'edge:set-view-bounds',
    (
      _event,
      params: {
        tabId: string;
        webContentsId: number;
        x: number;
        y: number;
        width: number;
        height: number;
        visible: boolean;
      },
    ) => {
      const { tabId, webContentsId, x, y, width, height, visible } = params;
      if (!tabId || !webContentsId) {
        return;
      }
      applyBounds(tabId, webContentsId, { x, y, width, height }, visible);
    },
  );

  // info tab 关闭：渲染层已通过 edge:webview-destroyed 通知桥层清理映射，此处摘除原生视图
  ipcMain.on(
    'edge:webview-destroyed-host',
    (_event, params: { tabId: string }) => {
      if (params?.tabId) {
        releaseEntry(params.tabId);
      }
    },
  );

  aiLogger.info('[EdgeWebViewHost] bounds 控制通道已注册');
}

// info PoC 诊断：当前托管视图清单（E2E/日志排查用）
export function getWebViewHostStats(): { tabIds: string[] } {
  return { tabIds: Array.from(hostEntries.keys()) };
}
