// info edgeWebViewHost：主进程原生 WebContentsView 宿主（对齐 VS Code browserView.ts 方案）
// info 定位：主进程直接 new WebContentsView({ webPreferences }) + loadURL 创建 guest 视图，
// info 渲染层不再创建 <webview>，仅保留 bounds 占位 div 上报几何信息。
// info 好处（相对 <webview> 标签）：主进程直接持有视图（无焦点路由 hack）、原生 Input 域（可删键盘
// info 翻译层）、capturePage 后台截图、findInPage 等新 API、webviewTag 弃用方向的官方替代。

import { BrowserWindow, WebContentsView } from 'electron';
import { ipcMain } from 'electron';
import { aiLogger } from '../../../../logger';
import { getEdgePreloadPath } from '../edgePlaywright/edgePlaywrightWire';

// info 单个宿主条目：WebContentsView + 当前挂载窗口 + 生命周期状态
interface WebViewHostEntry {
  readonly view: WebContentsView;
  // info 当前挂载的窗口（跨窗口移动时 removeChildView + addChildView）
  currentWindow: BrowserWindow | undefined;
  // info 期望可见态（visible 请求在 layout 前暂存，避免视图闪现在 (0,0)）
  wantsVisible: boolean;
  // info 是否已完成首次 layout（bounds 同步）
  hasBeenLaidOut: boolean;
  // info guest 事件监听器集合（destroy 清理时逐个 removeListener，防止重复投递）
  readonly guestListeners: Array<() => void>;
}

// info tabId → 宿主条目
const hostEntries = new Map<string, WebViewHostEntry>();
// info webContentsId → tabId（destroyed 清理反查）
const tabIdByContentsId = new Map<number, string>();

// info 控制通道 handler 注册标志（与 edgeIpcControlHandler 同模式幂等）
let boundsHandlerRegistered = false;

// info guest 事件 → 渲染层转发通道前缀
const GUEST_EVENT_CHANNEL = 'edge:guest-event';

// info 转发到渲染层的 guest 事件类型（对齐 webview DOM 事件名，渲染层 handler 原样复用）
type GuestEventType =
  | 'did-start-loading'
  | 'did-stop-loading'
  | 'did-finish-load'
  | 'did-fail-load'
  | 'did-navigate'
  | 'did-navigate-in-page'
  | 'page-title-updated'
  | 'page-favicon-updated'
  | 'render-process-gone'
  | 'dom-ready'
  | 'new-window'
  | 'console-message';

type GuestEventPayload = {
  tabId: string;
  type: GuestEventType;
  data: Record<string, unknown>;
};

// info guest 事件 → 渲染层转发（事件名对齐 webview DOM 事件，渲染层按同一命名处理）
function emitGuestEvent(
  tabId: string,
  type: GuestEventType,
  data: Record<string, unknown>,
): void {
  const entry = hostEntries.get(tabId);
  const win = entry?.currentWindow;
  if (!win || win.isDestroyed()) {
    return;
  }
  const payload: GuestEventPayload = { tabId, type, data };
  try {
    win.webContents.send(GUEST_EVENT_CHANNEL, payload);
  } catch {
    // info 窗口正在销毁时的投递失败可忽略
  }
}

// info 创建主进程原生视图（对齐 VS Code：new WebContentsView → setBounds → setBackgroundColor
// info → setVisible(false) → addChildView → loadURL；可见性由首次 bounds 上报驱动）
export function createEdgeView(
  tabId: string,
  url: string,
  hostWindow: BrowserWindow,
): { webContentsId: number } {
  const existing = hostEntries.get(tabId);
  if (existing) {
    return { webContentsId: existing.view.webContents.id };
  }

  // info preload 路径未就绪时抛错（调用方 catch 后返回失败，渲染层可重试）
  const preloadPath = getEdgePreloadPath();

  // info webPreferences 对齐 VS Code browserView.ts：无 node 集成 + 沙箱隔离 + 子帧 preload + 导航不抢焦点
  const view = new WebContentsView({
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: true,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      focusOnNavigation: false,
    },
  });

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
    guestListeners: [],
  };
  hostEntries.set(tabId, entry);

  const wc = view.webContents;
  tabIdByContentsId.set(wc.id, tabId);

  // info guest 事件转发（VS Code 式纯推送，35 组二分实验收敛 + VS Code 架构对齐）：
  // info 崩溃机理（Electron 41/42 Windows，v8_inspector 路径）：guest 事件回调链内「执行过任一
  // info JS handler」之后，主进程后续在独立 timer 中向其他 webContents send 会触发确定性
  // info native crash（0xC0000005）；单独的 handler 执行或单独的 timer send 均安全。
  // info VS Code（Electron 42.9.3）同场景不崩的架构原因：纯推送式——事件回调内直接组装
  // info payload 并 fire，全链路无独立 timer send（对齐 browserView.ts setupEventListeners）。
  // info 本实现采用同一形态：全部 guest 事件在回调内直接 emitGuestEvent 推送，无 flushTimer。
  // info 例外：favicon 为异步查询（executeJavaScript），在 Promise 回调（非 guest 事件回调链）
  // info 中投递；失败加载的 URL 不同步（防渲染层地址栏回写死循环，对齐渲染层 did-fail-load 语义）。

  // info 导航事件：回调内直接推送（payload 由事件参数 + webContents 同步属性组装，对齐 VS Code）
  {
    const fireNavigation = (navUrl: string): void => {
      emitGuestEvent(tabId, 'did-navigate', {
        url: navUrl,
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
      });
    };
    const onNavigate = (_e: unknown, navUrl: string): void => {
      fireNavigation(navUrl);
    };
    wc.on('did-navigate', onNavigate);
    entry.guestListeners.push(() =>
      wc.removeListener('did-navigate', onNavigate),
    );

    // info 页内导航（SPA pushState/hash 跳转）：仅同步 URL，导航态与主帧导航一致
    const onNavigateInPage = (
      _e: unknown,
      navUrl: string,
      isMainFrame: boolean,
    ): void => {
      if (isMainFrame) {
        fireNavigation(navUrl);
      }
    };
    wc.on('did-navigate-in-page', onNavigateInPage);
    entry.guestListeners.push(() =>
      wc.removeListener('did-navigate-in-page', onNavigateInPage),
    );

    // info 加载失败：只同步 loading 状态，不同步失败 URL（防渲染层地址栏回写死循环）
    const onFailLoad = (
      _e: unknown,
      _errorCode: number,
      _errorDescription: string,
      _validatedURL: string,
      isMainFrame: boolean,
    ): void => {
      if (isMainFrame) {
        emitGuestEvent(tabId, 'did-fail-load', {});
      }
    };
    wc.on('did-fail-load', onFailLoad);
    entry.guestListeners.push(() =>
      wc.removeListener('did-fail-load', onFailLoad),
    );
  }

  // info 页面元数据：标题/加载态/完成事件，回调内直接推送
  {
    const onTitleUpdated = (_e: unknown, title: string): void => {
      emitGuestEvent(tabId, 'page-title-updated', { title });
    };
    wc.on('page-title-updated', onTitleUpdated);
    entry.guestListeners.push(() =>
      wc.removeListener('page-title-updated', onTitleUpdated),
    );

    const onStartLoading = (): void => {
      emitGuestEvent(tabId, 'did-start-loading', {});
    };
    wc.on('did-start-loading', onStartLoading);
    entry.guestListeners.push(() =>
      wc.removeListener('did-start-loading', onStartLoading),
    );

    const onStopLoading = (): void => {
      emitGuestEvent(tabId, 'did-stop-loading', {});
      // info 加载完成补发 finish-load（渲染层据此记录访问历史，附带最新 url/title）
      emitGuestEvent(tabId, 'did-finish-load', {
        url: wc.getURL(),
        title: wc.getTitle(),
      });
    };
    wc.on('did-stop-loading', onStopLoading);
    entry.guestListeners.push(() =>
      wc.removeListener('did-stop-loading', onStopLoading),
    );
  }

  // info 页面内 favicon 查询脚本：取 link[rel~=icon] 第一条 href（相对路径自动解析为绝对 URL）
  const FAVICON_QUERY_SCRIPT =
    '(function(){var l=document.querySelector("link[rel~=icon]");return l?l.href:"";})()';
  // info favicon：加载完成后异步查询页面内 icon（executeJavaScript 在 dom-ready 后的
  // info Promise 回调中调用，非 guest 事件回调链；对齐 VS Code 用异步 fetch 延迟 fire 的模式）
  {
    // info 已查询 favicon 的 URL（每 URL 每轮加载仅查询一次）
    let faviconQueriedUrl = '';
    const onDomReady = (): void => {
      const url = wc.getURL();
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        return;
      }
      if (url === faviconQueriedUrl) {
        return;
      }
      faviconQueriedUrl = url;
      void wc
        .executeJavaScript(FAVICON_QUERY_SCRIPT)
        .then((href) => {
          if (wc.isDestroyed()) {
            return;
          }
          const favicon = typeof href === 'string' ? href : '';
          if (favicon) {
            emitGuestEvent(tabId, 'page-favicon-updated', {
              favicons: [favicon],
            });
          }
        })
        .catch(() => {
          // info 页面尚未就绪/跨域受限时查询失败，重置标记允许下次 dom-ready 重试
          faviconQueriedUrl = '';
        });
    };
    wc.on('dom-ready', onDomReady);
    entry.guestListeners.push(() => wc.removeListener('dom-ready', onDomReady));
  }

  // info 进程与控制台事件（纯推送形态）：
  // info render-process-gone — 无替代信号源，进程死亡必须即时投递
  {
    const listener = (_e: unknown, details: { reason?: string }) => {
      emitGuestEvent(tabId, 'render-process-gone', { reason: details?.reason });
    };
    wc.on('render-process-gone', listener);
    entry.guestListeners.push(() =>
      wc.removeListener('render-process-gone', listener),
    );
  }
  // info console-message — 渲染层元素选择链路依赖即时消息，回调内直接推送
  // info （对齐 VS Code「低频大体积才缓存-拉取」的分工，元素选择属低频即时场景）
  {
    const listener = (_e: unknown, level: number, message: string) => {
      emitGuestEvent(tabId, 'console-message', { level, message });
    };
    wc.on('console-message', listener);
    entry.guestListeners.push(() =>
      wc.removeListener('console-message', listener),
    );
  }

  // info setWindowOpenHandler 替代 webview new-window：拦截弹窗转交渲染层决策（后台开 tab）
  wc.setWindowOpenHandler(({ url: targetUrl, disposition }) => {
    emitGuestEvent(tabId, 'new-window', { url: targetUrl, disposition });
    return { action: 'deny' };
  });

  // info webContents 销毁（tab 关闭/渲染进程崩溃）时同步清理宿主
  wc.once('destroyed', () => {
    releaseEntry(tabId);
  });

  // info 挂载到宿主窗口并加载目标 URL
  hostWindow.contentView.addChildView(view);
  entry.currentWindow = hostWindow;
  void wc.loadURL(url);

  aiLogger.info(
    `[EdgeWebViewHost] 原生视图已创建: tabId=${tabId}, url=${url}, webContentsId=${wc.id}`,
  );
  return { webContentsId: wc.id };
}

// info 销毁指定 tab 的原生视图（closeTab 主动路径；destroyed 事件兜底路径共用 releaseEntry）。
// info 顺序对齐 VS Code browserView.dispose：先摘除窗口挂载再 close webContents，
// info Windows 上「先销毁后摘除」会触发 native crash（electronjs#44934 同模式）
export function destroyEdgeView(tabId: string): void {
  const entry = hostEntries.get(tabId);
  if (!entry) {
    return;
  }
  const wc = entry.view.webContents;
  if (wc.isDestroyed()) {
    releaseEntry(tabId);
    return;
  }
  // info 先同步摘除窗口挂载（避免销毁过程中视图仍参与合成），再关闭 webContents
  try {
    if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
      entry.currentWindow.contentView.removeChildView(entry.view);
      entry.currentWindow = undefined;
    }
  } catch {
    // info 窗口正在销毁时摘除失败可忽略
  }
  wc.once('destroyed', () => releaseEntry(tabId));
  wc.close();
}

// info 释放宿主条目：摘除窗口挂载 + 清理 guest 监听 + 删除索引（不主动 close webContents）
function releaseEntry(tabId: string): void {
  const entry = hostEntries.get(tabId);
  if (!entry) {
    return;
  }
  for (const dispose of entry.guestListeners) {
    try {
      dispose();
    } catch {
      // info webContents 已销毁时 removeListener 可能抛错，忽略
    }
  }
  try {
    if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
      entry.currentWindow.contentView.removeChildView(entry.view);
    }
  } catch {
    /* 视图可能已随 webContents 销毁 */
  }
  hostEntries.delete(tabId);
  const contentsId = entry.view.webContents.id;
  if (tabIdByContentsId.get(contentsId) === tabId) {
    tabIdByContentsId.delete(contentsId);
  }
  aiLogger.info(`[EdgeWebViewHost] 释放视图: tabId=${tabId}`);
}

// info 查询指定 tab 的 webContentsId（agent 链路/注册表接线用）
export function getEdgeViewWebContentsId(tabId: string): number | undefined {
  const entry = hostEntries.get(tabId);
  if (!entry || entry.view.webContents.isDestroyed()) {
    return undefined;
  }
  return entry.view.webContents.id;
}

// info 按 tabId 切换视图可见态（switchTab 主进程路径；渲染层 bounds 通道仍可收窄几何）
export function setEdgeViewVisible(tabId: string, visible: boolean): void {
  const entry = hostEntries.get(tabId);
  if (!entry || entry.view.webContents.isDestroyed()) {
    return;
  }
  entry.wantsVisible = visible;
  if (!entry.hasBeenLaidOut) {
    // info 未完成首次 layout 前不显示（防闪现在默认 bounds 位置）
    return;
  }
  if (visible) {
    if (!entry.view.getVisible()) {
      entry.view.setVisible(true);
    }
    return;
  }
  const win = entry.currentWindow;
  if (win && !win.isDestroyed() && entry.view.webContents.isFocused()) {
    win.webContents.focus();
  }
  entry.view.setVisible(false);
}

// info 将指定 tab 的视图挂载到目标窗口（浮层/多窗口防御性支持，当前单窗口场景近似 no-op）
export function attachEdgeViewToWindow(
  tabId: string,
  win: BrowserWindow,
): void {
  const entry = hostEntries.get(tabId);
  if (!entry || win.isDestroyed()) {
    return;
  }
  if (entry.currentWindow === win) {
    return;
  }
  if (entry.currentWindow && !entry.currentWindow.isDestroyed()) {
    entry.currentWindow.contentView.removeChildView(entry.view);
  }
  win.contentView.addChildView(entry.view);
  entry.currentWindow = win;
  aiLogger.info(
    `[EdgeWebViewHost] 视图迁移窗口: tabId=${tabId}, windowId=${win.id}`,
  );
}

// info 同步 bounds 与可见态（对齐 VS Code layout：未 layout 不显示；隐藏时归还焦点到窗口）
function applyBounds(
  tabId: string,
  bounds: { x: number; y: number; width: number; height: number },
  visible: boolean,
): void {
  const entry = hostEntries.get(tabId);
  if (!entry || entry.view.webContents.isDestroyed()) {
    return;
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

  // info 可见态：仅已 layout 才允许显示；隐藏时归还焦点
  entry.wantsVisible = visible;
  if (visible) {
    if (!entry.view.getVisible()) {
      entry.view.setVisible(true);
    }
  } else {
    const win = entry.currentWindow;
    if (win && !win.isDestroyed() && entry.view.webContents.isFocused()) {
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

  // info 渲染层 EdgeWebView 占位容器 bounds 变化（首报/ResizeObserver/浮层遮罩）时同步视图
  ipcMain.on(
    'edge:set-view-bounds',
    (
      _event,
      params: {
        tabId: string;
        webContentsId?: number;
        x: number;
        y: number;
        width: number;
        height: number;
        visible: boolean;
      },
    ) => {
      const { tabId, x, y, width, height, visible } = params;
      if (!tabId || !hostEntries.has(tabId)) {
        return;
      }
      applyBounds(tabId, { x, y, width, height }, visible);
    },
  );

  // info 渲染层卸载通知：销毁原生视图（渲染层关 tab / 页面卸载时触发）。
  // info preload sendMessage(channel, ...args) 展开约定：主进程直接收 (tabId) 字符串
  ipcMain.on('edge:view-destroy', (_event, tabId: string) => {
    if (tabId) {
      aiLogger.info(`[EdgeWebViewHost] 渲染层请求销毁视图: tabId=${tabId}`);
      destroyEdgeView(tabId);
    }
  });

  // info UI 建 tab 通知：渲染层手动建 tab（+ 按钮/书签/历史）时让主进程补建原生视图。
  // info agent 建视图走 edgeIpcBridge.createTab（主进程为源头），UI 建视图以渲染层为源头，此通道补齐反向链路。
  // info 注意 preload sendMessage(channel, ...args) 展开约定：主进程签名直接收 (payload) 单参数
  ipcMain.on(
    'edge:ui-create-tab',
    (_event, params: { tabId: string; url: string; background?: boolean }) => {
      if (!params?.tabId || !params.url) {
        return;
      }
      void import('./edgeIpcBridge').then(({ getEdgeIpcBridge }) =>
        getEdgeIpcBridge().adoptUiTab(
          params.tabId,
          params.url,
          params.background,
        ),
      );
    },
  );

  // info 视图操作通道：渲染层 EdgeWebViewRef 经此代理到主进程 webContents
  // info preload invokeMessage(channel, ...args) 展开约定：主进程直接收 (tabId, op, arg)
  ipcMain.handle(
    'edge:view-op',
    (_event, tabId: string, op: string, arg?: string): Promise<unknown> => {
      const entry = hostEntries.get(tabId);
      const wc = entry?.view.webContents;
      if (!entry || !wc || wc.isDestroyed()) {
        throw new Error('视图不存在或已销毁');
      }
      switch (op) {
        case 'reload':
          wc.reload();
          return Promise.resolve(true);
        case 'stop':
          wc.stop();
          return Promise.resolve(true);
        case 'goBack':
          wc.goBack();
          return Promise.resolve(true);
        case 'goForward':
          wc.goForward();
          return Promise.resolve(true);
        case 'loadURL':
          if (arg) {
            void wc.loadURL(arg);
          }
          return Promise.resolve(true);
        case 'openDevTools':
          wc.openDevTools();
          return Promise.resolve(true);
        case 'enableElementSelection':
          // info 元素选择脚本复用渲染层同源模块（跨层引用同 bundle，无运行时依赖）
          return import('../../../../../../renderer/src/features/edge/components/AiSidebar/utils/elementSelectionScript').then(
            (m) => wc.executeJavaScript(m.createElementSelectionScript()),
          );
        case 'disableElementSelection':
          return import('../../../../../../renderer/src/features/edge/components/AiSidebar/utils/elementSelectionScript').then(
            (m) =>
              wc.executeJavaScript(m.createDisableElementSelectionScript()),
          );
        case 'executeJavaScript':
          if (!arg) {
            throw new Error('缺少脚本参数');
          }
          // info URL 协议白名单（对齐旧渲染层 executePageAction 的 CSP 防线）
          {
            const currentUrl = wc.getURL();
            if (
              currentUrl &&
              !currentUrl.startsWith('http://') &&
              !currentUrl.startsWith('https://')
            ) {
              throw new Error('CSP_BLOCKED: 当前页面协议不支持页面操作');
            }
            return wc.executeJavaScript(arg);
          }
        default:
          throw new Error(`未知视图操作: ${op}`);
      }
    },
  );

  // info 截图通道：主进程整页分段截图（对齐旧渲染层滚动分段 + 拼接逻辑，拼接改主进程完成）
  // info preload invokeMessage(channel, ...args) 展开约定：主进程直接收 (payload) 单参数
  ipcMain.handle(
    'edge:view-screenshot',
    async (_event, payload: { tabId: string }) => {
      return captureViewScreenshot(payload?.tabId ?? '');
    },
  );

  aiLogger.info('[EdgeWebViewHost] bounds 控制通道已注册');
}

// info 诊断：当前托管视图清单（E2E/日志排查用）
export function getWebViewHostStats(): { tabIds: string[] } {
  return { tabIds: Array.from(hostEntries.keys()) };
}

// info 截图结果（渲染层 captureScreenshot 契约，buffer 以 base64 dataUrl 跨 IPC 传递）
type ViewScreenshotResult =
  | {
      success: true;
      dataUrl: string;
      rawBuffer: Uint8Array;
      width: number;
      height: number;
    }
  | { success: false; error: string; errorCode: string };

// info 带超时的 Promise 竞速（截图各阶段防卡死）
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('截图超时')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// info 延迟工具
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// info 整页分段截图：滚动探测（自动发现 SPA 滚动容器）→ 分段 capturePage → nativeImage 拼接
async function captureViewScreenshot(
  tabId: string,
): Promise<ViewScreenshotResult> {
  const entry = hostEntries.get(tabId);
  const wc = entry?.view.webContents;
  if (!entry || !wc || wc.isDestroyed()) {
    return {
      success: false,
      error: 'WebView 未就绪',
      errorCode: 'WEBVIEW_NOT_READY',
    };
  }

  // info URL 协议白名单（对齐旧渲染层 captureScreenshot 的 CSP 防线）
  const currentUrl = wc.getURL();
  if (
    currentUrl &&
    !currentUrl.startsWith('http://') &&
    !currentUrl.startsWith('https://')
  ) {
    return {
      success: false,
      error: '当前页面协议不支持截图',
      errorCode: 'CSP_BLOCKED',
    };
  }

  const MAX_SCROLL = 15000;
  const CAPTURE_TIMEOUT = 15000;

  try {
    // ── Phase 1: 获取页面尺寸（自动发现滚动容器，滚动到底触发懒加载） ──
    const pageInfo: unknown = await withTimeout(
      wc.executeJavaScript(`
        (function(){
          var docEl = document.documentElement;
          var body = document.body;
          var ih = window.innerHeight || 0;

          // 从指定元素获取尺寸
          function meas(el) {
            if (!el) return null;
            try {
              var sh = Math.max(el.scrollHeight || 0, el.offsetHeight || 0);
              var pw = Math.max(el.clientWidth || 0, el.scrollWidth || 0);
              var cih = (el === docEl || el === body) ? ih : (el.clientHeight || ih);
              return { scrollHeight: sh, innerHeight: cih, pageWidth: pw };
            } catch(e) { return null; }
          }

          // 生成唯一 CSS 选择器
          function sel(el) {
            if (!el || el === docEl || el === body) return '';
            if (el.id) return '#' + CSS.escape(el.id);
            // 用 tag + class 构建（最多 2 个 class）
            var tag = el.tagName.toLowerCase();
            var cls = '';
            if (el.className && typeof el.className === 'string') {
              cls = el.className.trim().split(/\\s+/).filter(function(c){ return c.length > 0; }).slice(0,2).map(function(c){ return '.' + CSS.escape(c); }).join('');
            }
            return tag + cls;
          }

          // 查找实际滚动容器
          function findContainer() {
            var m;

            // 1. documentElement 本身就是可滚动的
            m = meas(docEl);
            if (m && m.scrollHeight > m.innerHeight + 2) {
              return { scrollSelector: '', scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
            }

            // 2. body 可滚动
            m = meas(body);
            if (m && m.scrollHeight > m.innerHeight + 2) {
              return { scrollSelector: '', scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
            }

            // 3. 常见 SPA 容器
            var common = document.querySelectorAll('#__next, #root, #app, #main, main, .main, [role="main"], #content, .content, #page-content, .page-content, #layout, .layout');
            for (var i = 0; i < common.length; i++) {
              m = meas(common[i]);
              if (m && m.scrollHeight > m.innerHeight + 2) {
                return { scrollSelector: sel(common[i]), scrollHeight: m.scrollHeight, innerHeight: m.innerHeight, pageWidth: m.pageWidth };
              }
            }

            // 4. 全局扫描 overflow:auto/scroll 元素（限制 500 个避免卡死）
            var all = docEl ? docEl.querySelectorAll('*') : [];
            var limit = Math.min(all.length, 500);
            var best = null, bestSh = 0, bestSel = '';
            for (var i = 0; i < limit; i++) {
              var el = all[i];
              if (el === body || !el) continue;
              try {
                var cs = window.getComputedStyle(el);
                var oy = cs.overflowY || '';
                if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
                  if (el.scrollHeight > bestSh) { bestSh = el.scrollHeight; best = el; bestSel = sel(el); }
                }
              } catch(e) {}
            }
            if (best) {
              m = meas(best);
              return { scrollSelector: bestSel, scrollHeight: bestSh, innerHeight: m ? m.innerHeight : ih, pageWidth: m ? m.pageWidth : 0 };
            }

            // 5. 兜底：用 documentElement 的尺寸
            m = meas(docEl);
            return { scrollSelector: '', scrollHeight: Math.max(m ? m.scrollHeight : ih, ih), innerHeight: m ? m.innerHeight : ih, pageWidth: m ? m.pageWidth : 0 };
          }

          var info = findContainer();

          // 滚动到底部触发懒加载
          try {
            var scrollScript = info.scrollSelector
              ? '(function(){ var el = document.querySelector("' + info.scrollSelector + '"); if(el) el.scrollTop = el.scrollHeight; })()'
              : 'window.scrollTo(0, document.documentElement.scrollHeight || document.body.scrollHeight || 0)';
            eval(scrollScript);
          } catch(e) {}

          return new Promise(function(r){
            setTimeout(function(){
              // 懒加载后重新读取尺寸
              if (info.scrollSelector) {
                try {
                  var el = document.querySelector(info.scrollSelector);
                  if (el) { info.scrollHeight = Math.max(el.scrollHeight || 0, info.scrollHeight); }
                } catch(e) {}
              } else {
                info.scrollHeight = Math.max(document.documentElement.scrollHeight || 0, info.scrollHeight);
              }
              r(info);
            }, 500);
          });
        })()
      `),
      20000,
    );

    // 立刻回到顶部
    if (pageInfo && typeof pageInfo === 'object') {
      const scrollSelector = (pageInfo as Record<string, unknown>)
        .scrollSelector;
      if (
        scrollSelector &&
        typeof scrollSelector === 'string' &&
        scrollSelector.length > 0
      ) {
        wc.executeJavaScript(
          '(function(){ var el = document.querySelector("' +
            scrollSelector +
            '"); if(el) el.scrollTop = 0; })()',
        ).catch(() => {});
      } else {
        wc.executeJavaScript('window.scrollTo(0, 0)').catch(() => {});
      }
    }

    if (!pageInfo || typeof pageInfo !== 'object') {
      return {
        success: false,
        error: '获取页面尺寸失败',
        errorCode: 'DIMENSION_ERROR',
      };
    }

    const info = pageInfo as {
      scrollHeight: number;
      innerHeight: number;
      pageWidth: number;
      scrollSelector: string;
    };
    // eslint-disable-next-line prefer-const
    let pageHeight = info.scrollHeight;
    const viewportHeight = info.innerHeight;
    const scrollSelector = info.scrollSelector || '';

    // info 尺寸无效时降级为单次可视区域截图（undefined < 1 为 false，不能仅靠 < 1 判断）
    if (
      typeof pageHeight !== 'number' ||
      typeof viewportHeight !== 'number' ||
      !isFinite(pageHeight) ||
      !isFinite(viewportHeight) ||
      pageHeight < 1 ||
      viewportHeight < 1
    ) {
      pageHeight = 0;
    }

    // info 上限裁剪
    if (pageHeight > MAX_SCROLL) {
      pageHeight = MAX_SCROLL;
    }

    // ── Phase 2: 短页面（≤ 1.5 视口或尺寸无效）→ 单次截图 ──
    if (pageHeight <= viewportHeight * 1.5 || pageHeight < 1) {
      const image = await withTimeout(wc.capturePage(), CAPTURE_TIMEOUT);
      if (image.isEmpty()) {
        return {
          success: false,
          error: '截图内容为空',
          errorCode: 'WEBVIEW_NOT_READY',
        };
      }
      let target = image;
      const size = image.getSize();
      if (size.width > 1920) {
        target = image.resize({ width: 1920 });
      }
      const pngBuffer = target.toPNG();
      const finalSize = target.getSize();
      return {
        success: true,
        dataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
        rawBuffer: new Uint8Array(
          pngBuffer.buffer,
          pngBuffer.byteOffset,
          pngBuffer.byteLength,
        ),
        width: finalSize.width,
        height: finalSize.height,
      };
    }

    // ── Phase 3: 滚动分段截图 ──
    const numSegments = Math.ceil(pageHeight / viewportHeight);
    const lastSegRemaining = pageHeight - (numSegments - 1) * viewportHeight;
    const segments: Array<{
      image: Electron.NativeImage;
      cropHeight: number;
      width: number;
      height: number;
    }> = [];

    for (let i = 0; i < numSegments; i++) {
      // info 非最后一段滚到 i*viewportHeight；最后一段滚到底让底部留空以便裁剪
      let scrollY: number;
      if (i < numSegments - 1) {
        scrollY = Math.min(i * viewportHeight, pageHeight - viewportHeight);
      } else {
        scrollY = (numSegments - 1) * viewportHeight;
      }
      scrollY = Math.max(0, Math.floor(scrollY));

      // info 根据滚动容器类型选择滚动方法
      if (scrollSelector) {
        // eslint-disable-next-line no-await-in-loop
        await wc.executeJavaScript(
          `(function(){ var el = document.querySelector('${scrollSelector}'); if(el) el.scrollTop = ${scrollY}; })()`,
        );
      } else {
        // eslint-disable-next-line no-await-in-loop
        await wc.executeJavaScript(`window.scrollTo(0, ${scrollY})`);
      }
      // eslint-disable-next-line no-await-in-loop
      await delay(200);

      // eslint-disable-next-line no-await-in-loop
      const image = await withTimeout(wc.capturePage(), CAPTURE_TIMEOUT);
      if (image.isEmpty()) {
        throw new Error(`第 ${i + 1}/${numSegments} 段截图内容为空`);
      }

      let target = image;
      const size = image.getSize();
      if (size.width > 1920) {
        target = image.resize({ width: 1920 });
      }
      const finalSize = target.getSize();

      // info 计算本段有效内容高度（最后一段仅取剩余内容部分）
      let cropHeight = finalSize.height;
      if (i === numSegments - 1) {
        const proportion = lastSegRemaining / viewportHeight;
        cropHeight = Math.round(finalSize.height * proportion);
        cropHeight = Math.max(1, Math.min(cropHeight, finalSize.height));
      }

      segments.push({
        image: target,
        cropHeight,
        width: finalSize.width,
        height: finalSize.height,
      });
    }

    // info 回到顶部
    if (scrollSelector) {
      wc.executeJavaScript(
        `(function(){ var el = document.querySelector('${scrollSelector}'); if(el) el.scrollTop = 0; })()`,
      ).catch(() => {});
    } else {
      wc.executeJavaScript('window.scrollTo(0, 0)').catch(() => {});
    }

    // ── Phase 4: nativeImage 拼接（主进程原生合成，无 Canvas 依赖） ──
    const totalWidth = segments[0].width;
    const totalHeight = segments.reduce((sum, seg) => sum + seg.cropHeight, 0);

    const canvas = Buffer.alloc(totalWidth * totalHeight * 4);
    let drawY = 0;
    for (const seg of segments) {
      // info 每段按 cropHeight 逐行拷贝 BGRA 像素（nativeImage 为 BGRA 内存布局）
      const bitmap = seg.image.toBitmap();
      const segStride = seg.width * 4;
      const copyBytes = seg.cropHeight * segStride;
      bitmap.copy(canvas, drawY * totalWidth * 4, 0, copyBytes);
      drawY += seg.cropHeight;
    }

    // info 主进程合成 BGRA → NativeImage → PNG（addImageRepresentations 需经 toDataURL）
    const { nativeImage } = await import('electron');
    const composed = nativeImage.createFromBuffer(canvas, {
      width: totalWidth,
      height: totalHeight,
    });
    const finalPng = composed.toPNG();
    return {
      success: true,
      dataUrl: `data:image/png;base64,${finalPng.toString('base64')}`,
      rawBuffer: new Uint8Array(
        finalPng.buffer,
        finalPng.byteOffset,
        finalPng.byteLength,
      ),
      width: totalWidth,
      height: totalHeight,
    };
  } catch (err) {
    // info 异常回滚到顶部（同时尝试 window 和常见 SPA 容器）
    wc.executeJavaScript(
      `window.scrollTo(0, 0); try { ['#__next','#root','#app','main'].forEach(function(s){ var e=document.querySelector(s); if(e) e.scrollTop=0; }); } catch(e){}`,
    ).catch(() => {});
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message, errorCode: 'TIMEOUT' };
  }
}
