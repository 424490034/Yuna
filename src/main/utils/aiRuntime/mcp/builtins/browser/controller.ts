// info 浏览器 MCP Server - CDP 控制器实现
// info 通过 Electron BrowserView + webContents.debugger(CDP) 驱动独立浏览器窗口
// info 普通模式使用持久化会话分区(保留 cookie),隐私模式使用内存分区
// info 支持多标签、标签栏 UI、空闲自动回收、LRU 窗口上限、协议白名单防护

import { BrowserView, BrowserWindow, nativeTheme } from 'electron';
import { randomUUID } from 'node:crypto';
import { aiLogger } from '../../../../logger';
import {
  BROWSER_USER_AGENT,
  DEFAULT_EXECUTE_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_MAX_CONTENT_CHARS,
  DEFAULT_MAX_WINDOWS,
  DEFAULT_NAVIGATION_TIMEOUT_MS,
  DEFAULT_SCREENSHOT_TIMEOUT_MS,
  SESSION_KEY_DEFAULT,
  SESSION_KEY_PRIVATE,
  TAB_BAR_HEIGHT,
  type FetchFormat,
  type FetchResult,
  type OpenResult,
  type ScreenshotFormat,
  type ScreenshotResult,
  type TabSummary,
  type WindowInfo,
} from './constants';
import { TAB_BAR_HTML } from './tabbarHtml';
import type { IBrowserController } from './types';
import { buildFetchExpression, convertContent, resolveTimeout, truncateContent } from './utils';

// info 运行时窗口信息(在共享 WindowInfo 基础上补充内部字段)
interface RuntimeWindowInfo extends WindowInfo {
  // info 内部窗口唯一 ID
  windowId: string;
  // info 标签栏 BrowserView(仅用户可见窗口创建)
  tabBarView: BrowserView | null;
}

// info CDP Runtime.evaluate 返回结果(仅解析所需字段)
interface EvaluateResultPayload {
  result?: { value?: unknown };
  exceptionDetails?: { exception?: { description?: string } };
}

// info 协议白名单:仅允许 http/https,拒绝 file:// 等非 web 协议
// info 防止模型诱导浏览器读取本地文件(绕过 fetch 侧 SSRF 防护)
function sanitizeRemoteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('仅支持 http/https 协议,拒绝非 web 协议: ' + rawUrl);
  }
  return trimmed;
}

// info CDP 浏览器控制器
// info 实现 IBrowserController 契约,内部管理窗口/标签/会话/CDP 命令
export class BrowserController implements IBrowserController {
  // info 窗口表(按 session key 区分普通/隐私模式)
  private readonly windows = new Map<string, RuntimeWindowInfo>();
  // info 空闲回收定时器(窗口 key → timer)
  private readonly idleTimers = new Map<string, NodeJS.Timeout>();
  // info 主题切换监听器引用(dispose 时移除)
  private readonly themeListener = (): void => {
    this.refreshAllTabBars();
  };

  constructor() {
    // info 监听系统主题变化,同步标签栏外观
    nativeTheme.on('updated', this.themeListener);
  }

  // info 释放全部资源(关闭所有窗口并移除主题监听)
  async dispose(): Promise<void> {
    nativeTheme.removeListener('updated', this.themeListener);
    for (const windowKey of this.windows.keys()) {
      await this.closeWindow(windowKey);
    }
  }

  // info 打开 URL:复用活跃标签或新建标签导航,可指定 format 同时抓取内容
  async open(
    url: string,
    options?: {
      timeout?: number;
      privateMode?: boolean;
      newTab?: boolean;
      showWindow?: boolean;
      format?: FetchFormat;
      selector?: string;
      maxChars?: number;
    },
  ): Promise<OpenResult & { content?: string | object }> {
    const privateMode = options?.privateMode ?? false;
    const timeout = resolveTimeout(
      options?.timeout,
      DEFAULT_NAVIGATION_TIMEOUT_MS,
    );
    const safeUrl = sanitizeRemoteUrl(url);
    const windowInfo = await this.getOrCreateWindow(privateMode, options?.showWindow ?? false);

    // info 确定目标标签:显式 newTab 或窗口无标签时新建,否则复用活跃标签
    let tabId: string | null = windowInfo.activeTabId;
    if (options?.newTab || !tabId) {
      const tab = await this.createTab(windowInfo);
      tabId = tab.id;
    }

    const tab = this.getTab(windowInfo, tabId);
    await this.navigateTab(windowInfo, tab, safeUrl, timeout);
    await this.refreshTabBar(windowInfo);

    // info 导航后按需抓取内容(与 fetch 等价逻辑)
    if (options?.format) {
      const content = await this.extractContent(
        windowInfo,
        tab.id,
        options.format,
        options.selector,
      );
      return {
        currentUrl: tab.url,
        title: tab.title,
        tabId: tab.id,
        content: truncateContent(content, options?.maxChars ?? DEFAULT_MAX_CONTENT_CHARS),
      };
    }

    return { currentUrl: tab.url, title: tab.title, tabId: tab.id };
  }

  // info 在页面上下文执行 JavaScript(通过 CDP Runtime.evaluate)
  async execute(
    code: string,
    options?: {
      timeout?: number;
      privateMode?: boolean;
      tabId?: string;
    },
  ): Promise<unknown> {
    const privateMode = options?.privateMode ?? false;
    const windowInfo = this.getWindowInfo(privateMode);
    const tabId = options?.tabId ?? windowInfo.activeTabId;
    const tab = this.getTab(windowInfo, tabId);
    const timeout = resolveTimeout(options?.timeout, DEFAULT_EXECUTE_TIMEOUT_MS);

    const payload = await this.evaluate(windowInfo, tab.id, code, timeout);
    return payload.result?.value ?? null;
  }

  // info 截图当前标签页(通过 CDP Page.captureScreenshot)
  async screenshot(
    options?: {
      fullPage?: boolean;
      format?: ScreenshotFormat;
      quality?: number;
      privateMode?: boolean;
      tabId?: string;
    },
  ): Promise<ScreenshotResult> {
    const privateMode = options?.privateMode ?? false;
    const windowInfo = this.getWindowInfo(privateMode);
    const tabId = options?.tabId ?? windowInfo.activeTabId;
    const tab = this.getTab(windowInfo, tabId);
    const format = options?.format ?? 'png';
    const timeout = resolveTimeout(
      options?.fullPage ? DEFAULT_SCREENSHOT_TIMEOUT_MS * 2 : DEFAULT_SCREENSHOT_TIMEOUT_MS,
      DEFAULT_SCREENSHOT_TIMEOUT_MS,
    );

    const payload = await this.sendCommand<{ data?: string }>(tab.id, 'Page.captureScreenshot', {
      format,
      quality: format === 'jpeg' ? options?.quality : undefined,
      captureBeyondViewport: options?.fullPage ?? false,
    }, timeout, windowInfo);
    const data = payload?.data;
    if (!data) {
      throw new Error('截图失败:CDP 未返回图像数据');
    }
    return { data, mimeType: format === 'png' ? 'image/png' : 'image/jpeg' };
  }

  // info 列出指定模式的标签页
  async listTabs(privateMode: boolean = false): Promise<TabSummary[]> {
    const windowInfo = this.windows.get(this.getSessionKey(privateMode));
    if (!windowInfo) {
      return [];
    }
    return Array.from(windowInfo.tabs.values()).map((tab) => ({
      tabId: tab.id,
      url: tab.url,
      title: tab.title,
    }));
  }

  // info 切换活跃标签
  async switchTab(privateMode: boolean, tabId: string): Promise<void> {
    const windowInfo = this.getWindowInfo(privateMode);
    this.getTab(windowInfo, tabId);
    windowInfo.activeTabId = tabId;
    windowInfo.lastActive = Date.now();
    this.scheduleIdleClose(windowInfo);
    await this.showActiveTab(windowInfo);
    await this.refreshTabBar(windowInfo);
  }

  // info 关闭指定标签
  async closeTab(privateMode: boolean, tabId: string): Promise<void> {
    const windowInfo = this.getWindowInfo(privateMode);
    this.getTab(windowInfo, tabId);
    const tab = windowInfo.tabs.get(tabId);
    if (!tab) {
      return;
    }
    if (tab.view) {
      this.destroyTabView(windowInfo, tab.view);
    }
    windowInfo.tabs.delete(tabId);

    // info 活跃标签被关闭时切换到剩余最后一个标签
    if (windowInfo.activeTabId === tabId) {
      const remaining = Array.from(windowInfo.tabs.keys());
      windowInfo.activeTabId = remaining.length > 0 ? remaining[remaining.length - 1] : null;
    }

    // info 标签全部关闭后关闭窗口
    if (windowInfo.tabs.size === 0) {
      await this.closeWindow(this.getSessionKey(privateMode));
      return;
    }
    await this.showActiveTab(windowInfo);
    await this.refreshTabBar(windowInfo);
  }

  // info 重置浏览器状态:关闭所有窗口 / 指定模式窗口 / 指定标签
  async reset(privateMode?: boolean, tabId?: string): Promise<void> {
    // info 指定 tabId:关闭该标签(需同时指定 privateMode)
    if (tabId && privateMode !== undefined) {
      await this.closeTab(privateMode, tabId);
      return;
    }
    // info 指定 privateMode:关闭对应模式窗口
    if (privateMode !== undefined) {
      await this.closeWindow(this.getSessionKey(privateMode));
      return;
    }
    // info 未指定:关闭全部窗口
    for (const windowKey of this.windows.keys()) {
      await this.closeWindow(windowKey);
    }
  }

  // info 抓取页面内容(open + format 的独立等价方法)
  async fetch(
    url: string,
    format: FetchFormat,
    options?: {
      timeout?: number;
      privateMode?: boolean;
      newTab?: boolean;
      showWindow?: boolean;
      selector?: string;
      maxChars?: number;
    },
  ): Promise<FetchResult> {
    const opened = await this.open(url, {
      timeout: options?.timeout,
      privateMode: options?.privateMode,
      newTab: options?.newTab,
      showWindow: options?.showWindow,
    });
    const windowInfo = this.getWindowInfo(options?.privateMode ?? false);
    const content = await this.extractContent(
      windowInfo,
      opened.tabId,
      format,
      options?.selector,
    );
    return {
      tabId: opened.tabId,
      content: truncateContent(content, options?.maxChars ?? DEFAULT_MAX_CONTENT_CHARS),
    };
  }

  // info ---- 内部实现 ----

  // info 获取会话 partition(普通持久化 / 隐私内存)
  private getPartition(privateMode: boolean): string {
    return privateMode ? `memory:${SESSION_KEY_PRIVATE}` : `persist:${SESSION_KEY_DEFAULT}`;
  }

  // info 获取窗口表 key
  private getSessionKey(privateMode: boolean): string {
    return privateMode ? SESSION_KEY_PRIVATE : SESSION_KEY_DEFAULT;
  }

  // info 获取窗口信息,不存在时抛错
  private getWindowInfo(privateMode: boolean): RuntimeWindowInfo {
    const windowInfo = this.windows.get(this.getSessionKey(privateMode));
    if (!windowInfo) {
      throw new Error(privateMode ? '隐私模式窗口不存在,请先 open 创建' : '普通模式窗口不存在,请先 open 创建');
    }
    return windowInfo;
  }

  // info 获取或创建窗口(含 LRU 上限淘汰)
  private async getOrCreateWindow(privateMode: boolean, showWindow: boolean): Promise<RuntimeWindowInfo> {
    const windowKey = this.getSessionKey(privateMode);
    const existing = this.windows.get(windowKey);
    if (existing) {
      existing.lastActive = Date.now();
      this.scheduleIdleClose(existing);
      // info 后续调用要求显示窗口时补建标签栏并显示
      if (showWindow && !existing.tabBarView) {
        await this.showWindow(existing);
      }
      return existing;
    }

    // info 达到窗口上限时按 LRU 淘汰最久未使用的窗口
    if (this.windows.size >= DEFAULT_MAX_WINDOWS) {
      this.evictLeastRecentlyUsed();
    }

    // info 创建独立隐藏 BrowserWindow(默认不可见,按需显示)
    const win = new BrowserWindow({
      width: 1200,
      height: 800,
      minWidth: 640,
      minHeight: 480,
      show: false,
      backgroundColor: '#ffffff',
      webPreferences: {
        partition: this.getPartition(privateMode),
        // info 禁止后台节流,保证隐藏窗口也能正常执行脚本与截图
        backgroundThrottling: false,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    win.setMenuBarVisibility(false);

    const windowInfo: RuntimeWindowInfo = {
      windowKey,
      windowId: randomUUID(),
      privateMode,
      window: win,
      tabs: new Map(),
      activeTabId: null,
      lastActive: Date.now(),
      tabBarView: null,
    };
    this.windows.set(windowKey, windowInfo);

    // info 窗口关闭时清理状态
    win.on('closed', () => {
      this.clearIdleTimer(windowKey);
      this.windows.delete(windowKey);
    });
    // info 窗口尺寸变化时重排标签栏与页面视图
    win.on('resize', () => {
      this.updateViewBounds(windowInfo).catch((error) => {
        aiLogger.warn('[BrowserMCP] 窗口尺寸更新失败', { error });
      });
    });

    // info 用户可见时创建标签栏并显示
    if (showWindow) {
      await this.showWindow(windowInfo);
    }
    this.scheduleIdleClose(windowInfo);
    return windowInfo;
  }

  // info 显示窗口并创建标签栏
  private async showWindow(windowInfo: RuntimeWindowInfo): Promise<void> {
    const win = windowInfo.window;
    if (!win || win.isDestroyed()) {
      return;
    }
    await this.createTabBarView(windowInfo);
    win.show();
  }

  // info 创建标签栏 BrowserView(加载 TAB_BAR_HTML,转发 postMessage 到 console)
  private async createTabBarView(windowInfo: RuntimeWindowInfo): Promise<void> {
    if (windowInfo.tabBarView) {
      return;
    }
    const win = windowInfo.window;
    if (!win || win.isDestroyed()) {
      return;
    }
    const tabBarView = new BrowserView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    windowInfo.tabBarView = tabBarView;
    win.addBrowserView(tabBarView);

    // info 标签栏动作:tabbar 页面 postMessage → 注入脚本转发 console → 主进程监听解析
    tabBarView.webContents.on('console-message', (_event, _level, message) => {
      try {
        const parsed = JSON.parse(message) as { channel?: string; payload?: { type: string; tabId?: string; url?: string } };
        if (parsed?.channel === 'tabbar-action' && parsed.payload) {
          void this.handleTabBarAction(windowInfo, parsed.payload);
        }
      } catch {
        // info 非 JSON 日志,忽略
      }
    });

    await tabBarView.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(TAB_BAR_HTML));
    // info 注入脚本:捕获页面 postMessage 并转成 JSON console 日志供主进程读取
    tabBarView.webContents
      .executeJavaScript(
        `(function() {
          window.addEventListener('message', function(e) {
            if (e.data && e.data.channel === 'tabbar-action') {
              console.log(JSON.stringify(e.data));
            }
          });
        })();`,
      )
      .catch((error) => {
        aiLogger.debug('[BrowserMCP] 标签栏消息桥接注入失败', { error });
      });
  }

  // info 处理标签栏交互动作
  private async handleTabBarAction(
    windowInfo: RuntimeWindowInfo,
    action: { type: string; tabId?: string; url?: string },
  ): Promise<void> {
    const privateMode = windowInfo.privateMode;
    try {
      if (action.type === 'switch' && action.tabId) {
        await this.switchTab(privateMode, action.tabId);
      } else if (action.type === 'close' && action.tabId) {
        await this.closeTab(privateMode, action.tabId);
      } else if (action.type === 'new') {
        const tab = await this.createTab(windowInfo);
        await this.switchTab(privateMode, tab.id);
      } else if (action.type === 'navigate' && action.url) {
        const tabId = windowInfo.activeTabId;
        if (tabId) {
          const tab = this.getTab(windowInfo, tabId);
          await this.navigateTab(windowInfo, tab, sanitizeRemoteUrl(action.url), DEFAULT_NAVIGATION_TIMEOUT_MS);
          await this.refreshTabBar(windowInfo);
        }
      } else if (action.type === 'back' || action.type === 'forward') {
        const tabId = windowInfo.activeTabId;
        if (tabId) {
          const tab = this.getTab(windowInfo, tabId);
          const wc = tab.view?.webContents;
          if (wc && !wc.isDestroyed()) {
            if (action.type === 'back' && wc.canGoBack()) {
              wc.goBack();
            } else if (action.type === 'forward' && wc.canGoForward()) {
              wc.goForward();
            }
          }
        }
      } else if (action.type === 'refresh') {
        const tabId = windowInfo.activeTabId;
        if (tabId) {
          const tab = this.getTab(windowInfo, tabId);
          const wc = tab.view?.webContents;
          if (wc && !wc.isDestroyed()) {
            wc.reload();
          }
        }
      } else if (action.type === 'window-minimize') {
        windowInfo.window?.minimize();
      } else if (action.type === 'window-maximize') {
        const win = windowInfo.window;
        if (win) {
          if (win.isMaximized()) {
            win.unmaximize();
          } else {
            win.maximize();
          }
        }
      } else if (action.type === 'window-close') {
        await this.closeWindow(windowInfo.windowKey);
      }
    } catch (error) {
      aiLogger.warn('[BrowserMCP] 标签栏动作处理失败', { error, action });
    }
  }

  // info 创建新标签(页面视图 + 绑定生命周期事件)
  private async createTab(windowInfo: RuntimeWindowInfo): Promise<WindowInfo['tabs'] extends Map<string, infer T> ? T : never> {
    const win = windowInfo.window;
    if (!win || win.isDestroyed()) {
      throw new Error('窗口已被关闭');
    }
    const tabId = randomUUID();
    const view = new BrowserView({
      webPreferences: {
        partition: this.getPartition(windowInfo.privateMode),
        backgroundThrottling: false,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    const wc = view.webContents;
    wc.setUserAgent(BROWSER_USER_AGENT);
    // info 新窗口导航一律在系统浏览器打开,不接管
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));

    // info 页面加载完成后同步标签栏
    wc.on('did-finish-load', () => {
      const tab = windowInfo.tabs.get(tabId);
      if (tab) {
        tab.url = wc.getURL() || tab.url;
        tab.title = wc.getTitle() || tab.title;
      }
      this.refreshTabBar(windowInfo).catch((error) => {
        aiLogger.warn('[BrowserMCP] 标签栏刷新失败', { error });
      });
    });
    // info 页面标题变化时同步标签栏
    wc.on('page-title-updated', () => {
      const tab = windowInfo.tabs.get(tabId);
      if (tab) {
        tab.title = wc.getTitle() || tab.title;
      }
      this.refreshTabBar(windowInfo).catch((error) => {
        aiLogger.warn('[BrowserMCP] 标签栏刷新失败', { error });
      });
    });

    const tab = {
      id: tabId,
      url: 'about:blank',
      title: 'New Tab',
      lastActive: Date.now(),
      view,
    };
    windowInfo.tabs.set(tabId, tab);
    windowInfo.activeTabId = tabId;
    windowInfo.lastActive = Date.now();
    this.scheduleIdleClose(windowInfo);
    await this.showActiveTab(windowInfo);
    return tab as WindowInfo['tabs'] extends Map<string, infer T> ? T : never;
  }

  // info 获取标签,不存在时抛错
  private getTab(windowInfo: RuntimeWindowInfo, tabId: string | null): WindowInfo['tabs'] extends Map<string, infer T> ? T : never {
    if (!tabId) {
      throw new Error('当前窗口无活跃标签,请先 open 打开页面');
    }
    const tab = windowInfo.tabs.get(tabId);
    if (!tab) {
      throw new Error(`未找到标签: ${tabId}`);
    }
    return tab as WindowInfo['tabs'] extends Map<string, infer T> ? T : never;
  }

  // info 导航标签到目标 URL(等待加载完成或超时)
  private async navigateTab(
    windowInfo: RuntimeWindowInfo,
    tab: WindowInfo['tabs'] extends Map<string, infer T> ? T : never,
    url: string,
    timeoutMs: number,
  ): Promise<void> {
    const wc = tab.view?.webContents;
    if (!wc || wc.isDestroyed()) {
      throw new Error('标签页已销毁');
    }
    windowInfo.activeTabId = tab.id;
    windowInfo.lastActive = Date.now();
    this.scheduleIdleClose(windowInfo);
    await this.showActiveTab(windowInfo);
    await this.loadUrlWithTimeout(wc, url, timeoutMs);
    tab.url = wc.getURL() || url;
    tab.title = wc.getTitle() || tab.title;
    tab.lastActive = Date.now();
    void windowInfo;
  }

  // info 加载 URL 并等待完成(超时则抛错)
  private async loadUrlWithTimeout(
    wc: Electron.WebContents,
    url: string,
    timeoutMs: number,
  ): Promise<void> {
    let didFinish = false;
    const finishPromise = new Promise<void>((resolve) => {
      wc.once('did-finish-load', () => {
        didFinish = true;
        resolve();
      });
    });
    await wc.loadURL(url);
    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => {
        if (!didFinish) {
          reject(new Error(`页面加载超时(${timeoutMs}ms): ${url}`));
        }
      }, timeoutMs);
      // info 完成后清理定时器
      finishPromise.finally(() => clearTimeout(timer)).catch(() => undefined);
    });
    await Promise.race([finishPromise, timeoutPromise]);
  }

  // info 附加 CDP debugger 到标签 webContents
  private async ensureDebugger(windowInfo: RuntimeWindowInfo, tabId: string): Promise<Electron.WebContents['debugger']> {
    const tab = this.getTab(windowInfo, tabId);
    const wc = tab.view?.webContents;
    if (!wc || wc.isDestroyed()) {
      throw new Error('标签页已销毁');
    }
    if (!wc.debugger.isAttached()) {
      wc.debugger.attach('1.3');
    }
    return wc.debugger;
  }

  // info 发送 CDP 命令
  private async sendCommand<T>(
    tabId: string,
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
    windowInfo: RuntimeWindowInfo,
  ): Promise<T | undefined> {
    const debuggerApi = await this.ensureDebugger(windowInfo, tabId);
    // info 超时句柄:命令成功后清理,避免定时器残留导致进程无法退出
    let timeoutHandle: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error(`CDP 命令超时: ${method}`)), timeoutMs);
    });
    const command = Promise.resolve(debuggerApi.sendCommand(method, params)) as Promise<T>;
    try {
      return await Promise.race([command, timeoutPromise]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  // info 执行 CDP Runtime.evaluate 并解析结果/异常
  private async evaluate(
    windowInfo: RuntimeWindowInfo,
    tabId: string,
    expression: string,
    timeoutMs: number,
  ): Promise<EvaluateResultPayload> {
    const payload = await this.sendCommand<EvaluateResultPayload>(
      tabId,
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      timeoutMs,
      windowInfo,
    );
    const exceptionDetails = payload?.exceptionDetails;
    if (exceptionDetails?.exception?.description) {
      throw new Error(exceptionDetails.exception.description);
    }
    return payload ?? {};
  }

  // info 提取页面内容(CDP evaluate + 格式转换)
  private async extractContent(
    windowInfo: RuntimeWindowInfo,
    tabId: string,
    format: FetchFormat,
    selector?: string,
  ): Promise<string | object> {
    const timeoutMs = DEFAULT_NAVIGATION_TIMEOUT_MS;
    const payload = await this.evaluate(
      windowInfo,
      tabId,
      buildFetchExpression(format, selector),
      timeoutMs,
    );
    const raw = typeof payload.result?.value === 'string' ? payload.result.value : String(payload.result?.value ?? '');
    return convertContent(raw, format, selector);
  }

  // info 展示活跃标签(调整各视图边界,tabbar 顶部固定高度)
  private async showActiveTab(windowInfo: RuntimeWindowInfo): Promise<void> {
    const win = windowInfo.window;
    if (!win || win.isDestroyed()) {
      return;
    }
    const tab = windowInfo.activeTabId ? windowInfo.tabs.get(windowInfo.activeTabId) : undefined;
    for (const entry of windowInfo.tabs.values()) {
      if (entry.view && entry.id !== windowInfo.activeTabId) {
        win.removeBrowserView(entry.view);
      }
    }
    if (tab?.view) {
      win.addBrowserView(tab.view);
    }
    await this.updateViewBounds(windowInfo);
  }

  // info 重排视图边界:标签栏占顶部 TAB_BAR_HEIGHT,页面视图占剩余区域
  private async updateViewBounds(windowInfo: RuntimeWindowInfo): Promise<void> {
    const win = windowInfo.window;
    if (!win || win.isDestroyed()) {
      return;
    }
    const [width, height] = win.getContentSize();
    const hasTabBar = windowInfo.tabBarView !== null && !windowInfo.tabBarView.webContents.isDestroyed();
    if (hasTabBar && windowInfo.tabBarView) {
      windowInfo.tabBarView.setBounds({ x: 0, y: 0, width, height: TAB_BAR_HEIGHT });
    }
    const activeTab = windowInfo.activeTabId ? windowInfo.tabs.get(windowInfo.activeTabId) : undefined;
    if (activeTab?.view) {
      const yOffset = hasTabBar ? TAB_BAR_HEIGHT : 0;
      activeTab.view.setBounds({ x: 0, y: yOffset, width, height: height - yOffset });
    }
  }

  // info 刷新标签栏(重建 tab 列表与主题)
  private async refreshTabBar(windowInfo: RuntimeWindowInfo): Promise<void> {
    const tabBarView = windowInfo.tabBarView;
    if (!tabBarView || tabBarView.webContents.isDestroyed()) {
      return;
    }
    const tabs = Array.from(windowInfo.tabs.values()).map((tab) => ({
      id: tab.id,
      title: tab.title || 'New Tab',
      url: tab.url,
      active: tab.id === windowInfo.activeTabId,
    }));
    const script = `window.setTabs(${JSON.stringify(tabs)}); window.setTheme(${nativeTheme.shouldUseDarkColors});`;
    tabBarView.webContents.executeJavaScript(script).catch((error) => {
      aiLogger.debug('[BrowserMCP] 标签栏刷新失败', { error });
    });
  }

  // info 刷新全部窗口标签栏(主题切换时)
  private refreshAllTabBars(): void {
    for (const windowInfo of this.windows.values()) {
      this.refreshTabBar(windowInfo).catch((error) => {
        aiLogger.debug('[BrowserMCP] 标签栏主题刷新失败', { error });
      });
    }
  }

  // info 调度空闲自动关闭(每次活跃操作后重置计时)
  private scheduleIdleClose(windowInfo: RuntimeWindowInfo): void {
    this.clearIdleTimer(windowInfo.windowKey);
    const timer = setTimeout(() => {
      this.closeWindow(windowInfo.windowKey).catch((error) => {
        aiLogger.warn('[BrowserMCP] 空闲窗口关闭失败', { error });
      });
    }, DEFAULT_IDLE_TIMEOUT_MS);
    this.idleTimers.set(windowInfo.windowKey, timer);
  }

  // info 清除窗口空闲定时器
  private clearIdleTimer(windowKey: string): void {
    const timer = this.idleTimers.get(windowKey);
    if (timer) {
      clearTimeout(timer);
      this.idleTimers.delete(windowKey);
    }
  }

  // info 关闭窗口(销毁视图并清理状态)
  private async closeWindow(windowKey: string): Promise<void> {
    const windowInfo = this.windows.get(windowKey);
    if (!windowInfo) {
      return;
    }
    this.clearIdleTimer(windowKey);
    for (const tab of windowInfo.tabs.values()) {
      if (tab.view) {
        this.destroyTabView(windowInfo, tab.view);
      }
    }
    windowInfo.tabs.clear();
    const win = windowInfo.window;
    if (win && !win.isDestroyed()) {
      win.close();
    }
    this.windows.delete(windowKey);
  }

  // info 销毁页面视图:先移出窗口再释放
  // info 兼容 Electron 类型声明缺失(运行时存在 destroy,故安全类型转换调用)
  private destroyTabView(windowInfo: RuntimeWindowInfo, view: Electron.BrowserView): void {
    const win = windowInfo.window;
    if (win && !win.isDestroyed()) {
      win.removeBrowserView(view);
    }
    const viewWithDestroy = view as Electron.BrowserView & { destroy?: () => void };
    viewWithDestroy.destroy?.();
  }

  // info LRU 淘汰最久未使用的窗口(达到上限时)
  private evictLeastRecentlyUsed(): void {
    let oldestKey: string | null = null;
    let oldestActive = Number.POSITIVE_INFINITY;
    for (const [windowKey, windowInfo] of this.windows.entries()) {
      if (windowInfo.lastActive < oldestActive) {
        oldestActive = windowInfo.lastActive;
        oldestKey = windowKey;
      }
    }
    if (oldestKey) {
      this.closeWindow(oldestKey).catch((error) => {
        aiLogger.warn('[BrowserMCP] LRU 窗口淘汰失败', { error });
      });
    }
  }
}
