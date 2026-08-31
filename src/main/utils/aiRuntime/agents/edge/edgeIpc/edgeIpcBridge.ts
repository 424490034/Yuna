import { BrowserWindow, webContents, type WebContents } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import { aiLogger } from '../../../../logger';
import { EDGE_IPC_CHANNEL } from './edgeIpcTypes';
import type { SessionMapping } from './edgeIpcTypes';
import { ensureControlHandler } from './edgeIpcControlHandler';
import {
  createEdgeView,
  destroyEdgeView,
  setEdgeViewVisible,
  getEdgeViewWebContentsId,
  reapplyLastViewBounds,
} from './edgeWebViewHost';
import { getEdgeBrowserWin } from '../../../../routerWin/edge/win';
import mainWindowHolder from '../../../../nodeServer/mainWindow';
// info 新内核：自有页面注册表（接收 edge:view-register 上报，零旧代码）
import { getEdgeViewRegistry } from '../edgePlaywright/edgeViewRegistry';

/** EdgeIpcBridge — Edge 页面 IPC 桥接单例，对齐 TerminalIpcBridge 设计模式 */
export class EdgeIpcBridge {
  // info 会话 → 标签页映射（conversationId → SessionMapping）
  private sessionMappings = new Map<string, SessionMapping>();
  // info 后端预分配的 tabKey 集合（前端创建 tab 时先通过 IPC 获取，后端提前知晓）
  private reservedTabKeys = new Set<string>();

  /** 预分配 tabKey（前端创建 tab 前调用，后端提前知晓，消除注册延迟） */
  reserveTabKey(): string {
    const key = `tab-${uuidv4()}`;
    this.reservedTabKeys.add(key);
    aiLogger.info(`[EdgeIpcBridge] 预分配 tabKey: ${key}`);
    return key;
  }

  /** 注册会话对应的目标窗口与活跃标签页（conversationId === tabId，无需三级映射） */
  registerSession(
    conversationId: string,
    window: BrowserWindow,
    initialWebContents: WebContents,
  ): void {
    // info conversationId === tabId，直接建立二级映射
    this.sessionMappings.set(conversationId, {
      window,
      activeWebContents: initialWebContents,
    });
    // info C1 修复：监听 renderer 崩溃，兜底清理 pendingRequests（防止 pending 永久挂起）
    initialWebContents.on('render-process-gone', (_event, details) => {
      aiLogger.warn(
        `[EdgeIpcBridge] 渲染进程崩溃: conversationId=${conversationId}, reason=${details?.reason ?? 'unknown'}`,
      );
      this.unregisterSession(conversationId);
    });
    // info 清理预分配（已转为实际 session）
    this.reservedTabKeys.delete(conversationId);

    this.ensureControlHandler();
    aiLogger.info(
      `[EdgeIpcBridge] 会话已注册: conversationId=${conversationId}`,
    );
  }

  /** 注销会话（清理相关映射与注入缓存） */
  unregisterSession(conversationId: string): void {
    // info 新内核无 IIFE 注入缓存（零旧代码），无需 removeInjected
    this.sessionMappings.delete(conversationId);
    aiLogger.info(
      `[EdgeIpcBridge] 会话已注销: conversationId=${conversationId}`,
    );
  }

  // ===== P2-3 新增：Tab 管理（主进程原生视图路径） =====

  /** 切换到指定 tab（主进程直接控制视图显隐，渲染层 Redux 同步由渲染层自行处理） */
  async switchTab(tabId: string): Promise<void> {
    // info F41 修复保留：session 可能尚未注册（createTab 后台模式 + 注册延迟），等待最多 5s
    const start = Date.now();
    while (!this.sessionMappings.has(tabId) && Date.now() - start < 5000) {
      await new Promise((r) => setTimeout(r, 200));
    }

    const mapping = this.sessionMappings.get(tabId);
    if (mapping && mapping.window.isDestroyed()) {
      throw new Error(`切换 tab 失败：会话 ${tabId} 对应的 Edge 窗口不可用`);
    }
    // info 主进程直接控制视图显隐（渲染层 bounds 上报仍会持续同步几何）
    setEdgeViewVisible(tabId, true);
    // info 同步隐藏其余视图（单窗口多 tab，激活态互斥）
    for (const [otherTabId] of this.sessionMappings) {
      if (otherTabId !== tabId) {
        setEdgeViewVisible(otherTabId, false);
      }
    }
    // info 渲染层 Redux 同步激活态（通知 UI 切 tab）
    if (mapping && !mapping.window.isDestroyed()) {
      mapping.window.webContents.send(EDGE_IPC_CHANNEL.TAB_SWITCH, { tabId });
    }
    aiLogger.info(`[EdgeIpcBridge] 切换 tab: ${tabId}`);
  }

  /** 关闭指定 tab（主进程直接销毁原生视图 + 清理会话） */
  async closeTab(tabId: string): Promise<void> {
    const mapping = this.sessionMappings.get(tabId);
    if (mapping && !mapping.window.isDestroyed()) {
      mapping.window.webContents.send(EDGE_IPC_CHANNEL.TAB_CLOSE, { tabId });
    }
    // info 无论窗口是否存活，都销毁原生视图并清理 session
    destroyEdgeView(tabId);
    this.unregisterSession(tabId);
    aiLogger.info(`[EdgeIpcBridge] 关闭 tab: ${tabId}`);
  }

  /** 创建新 tab（主进程原生创建 WebContentsView，不再委托渲染层） */
  async createTab(url: string, background = false): Promise<{ tabId: string }> {
    const tabId = this.reserveTabKey();
    const win = this.resolveHostWindow();

    // info 无存活 Edge 窗口时创建失败（渲染层 UI 需先开窗）
    if (!win) {
      this.reservedTabKeys.delete(tabId);
      throw new Error('创建 tab 失败：没有存活的 Edge 浏览器窗口');
    }

    try {
      // info 主进程原生创建视图（WebContentsView + loadURL），渲染层仅上报 bounds
      const { webContentsId } = createEdgeView(tabId, url, win);
      // info 建立会话映射（取代渲染层 register-session 上报链路）
      this.sessionMappings.set(tabId, {
        window: win,
        activeWebContents: win.webContents,
        webviewWebContentsId: webContentsId,
      });
      // info 直接注册到页面注册表（原生视图非 webview 类型，须手动挂销毁监听）
      getEdgeViewRegistry().registerView(tabId, webContentsId);
      // info 注册表不自动监听非 webview 类型，这里补挂销毁联动
      const wc = webContents.fromId(webContentsId);
      wc?.once('destroyed', () => {
        getEdgeViewRegistry().unregisterView(tabId);
      });
    } catch (err) {
      this.reservedTabKeys.delete(tabId);
      throw new Error(
        `创建 tab 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    aiLogger.info(
      `[EdgeIpcBridge] 创建 tab: tabId=${tabId}, url=${url}, background=${background}`,
    );

    // info 渲染层 Redux 同步新增 tab 占位（EdgeWebView 占位组件挂载后上报 bounds）
    if (!win.isDestroyed()) {
      win.webContents.send(EDGE_IPC_CHANNEL.TAB_CREATE, {
        tabId,
        url,
        background,
      });
    }

    // info 后台 tab 立即隐藏视图（首次 bounds 上报前不显示，防闪现）
    if (background) {
      setEdgeViewVisible(tabId, false);
    }

    return { tabId };
  }

  /**
   * 收养渲染层 UI 建 tab：视图创建/映射/注册表逻辑与 createTab 一致，
   * 差异点：采用渲染层已生成的 tabId（不重新 reserve），且不回发 TAB_CREATE（渲染层 Redux 已建，防环）
   * @param preferredWindow 首选宿主窗口（IPC 发送方窗口；内部 EdgePage 与 Edge 独立窗口并存时必须指定，
   *                        否则 resolveHostWindow 启发式会把视图挂到另一窗口的既有会话窗口上）
   */
  async adoptUiTab(
    tabId: string,
    url: string,
    background = false,
    preferredWindow?: BrowserWindow,
  ): Promise<void> {
    // info 视图已存在（agent 路径已建或重复通知）时幂等返回
    if (getEdgeViewWebContentsId(tabId) !== undefined) {
      return;
    }

    // info 首选宿主窗口存活时直接使用，否则回退启发式解析（agent 路径无发送方窗口）
    const win =
      preferredWindow && !preferredWindow.isDestroyed()
        ? preferredWindow
        : this.resolveHostWindow();
    if (!win) {
      throw new Error('创建 tab 失败：没有存活的 Edge 浏览器窗口');
    }

    try {
      const { webContentsId } = createEdgeView(tabId, url, win);
      this.sessionMappings.set(tabId, {
        window: win,
        activeWebContents: win.webContents,
        webviewWebContentsId: webContentsId,
      });
      getEdgeViewRegistry().registerView(tabId, webContentsId);
      const wc = webContents.fromId(webContentsId);
      wc?.once('destroyed', () => {
        getEdgeViewRegistry().unregisterView(tabId);
      });
    } catch (err) {
      throw new Error(
        `收养 UI tab 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    aiLogger.info(
      `[EdgeIpcBridge] 收养 UI tab: tabId=${tabId}, url=${url}, background=${background}`,
    );

    // info 补建后重放渲染层最近上报的 bounds（首报可能早于视图创建被丢弃，
    // info 且渲染层容器未再变化时无新 ResizeObserver 触发，需主进程主动补 layout）
    reapplyLastViewBounds(tabId);

    // info 后台 tab 立即隐藏视图（首次 bounds 上报前不显示，防闪现）
    if (background) {
      setEdgeViewVisible(tabId, false);
    }
  }

  // info 解析视图宿主窗口：优先复用既有会话窗口，否则取任一存活 Edge 窗口，最后兜底桌面主窗口（内嵌 EdgePage 模式）
  private resolveHostWindow(): BrowserWindow | undefined {
    for (const [, mapping] of this.sessionMappings) {
      if (!mapping.window.isDestroyed()) {
        return mapping.window;
      }
    }
    const edgeWin = getEdgeBrowserWin();
    if (edgeWin) {
      return edgeWin;
    }
    // info 内嵌模式（桌面 EdgePage）无独立 Edge 窗口，兜底使用桌面主窗口作为视图宿主
    const mainWin = mainWindowHolder.getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      return mainWin;
    }
    return undefined;
  }

  /** 确保控制通道 handler 已注册（委托给 edgeIpcControlHandler 模块） */
  private ensureControlHandler(): void {
    // info 使用 getEdgeIpcBridge 获取单例引用（避免循环依赖）
    ensureControlHandler(getEdgeIpcBridge);
  }

  /** 等待指定 tabId 注册为真实会话（轮询 sessionMappings，最多 20 秒） */
  async waitForSessionReady(
    tabId: string,
    timeoutMs = 20000,
  ): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (this.sessionMappings.has(tabId)) return true;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return this.sessionMappings.has(tabId);
  }

  /** 获取当前所有活跃会话列表 + 预分配 tabKey（供 TabManager 使用） */
  getAllSessions(): Array<{ conversationId: string }> {
    const sessions: Array<{ conversationId: string }> = [];
    for (const [conversationId] of this.sessionMappings) {
      sessions.push({ conversationId });
    }
    // info 预分配的 tabKey 也加入（前端创建 tab 前已保留，agent 可直接使用）
    for (const key of this.reservedTabKeys) {
      sessions.push({ conversationId: key });
    }
    return sessions;
  }

  /** 获取指定会话的 webContents（用于跨 tab 感知/操作）
   *  主进程原生视图路径：webContentsId 在 createTab 时直接写入映射，无渲染层上报。
   */
  getTabWebContents(tabId: string): import('electron').WebContents | undefined {
    // info 优先从宿主条目取（createTab 后立即可用，无需等待任何上报）
    const hostContentsId = getEdgeViewWebContentsId(tabId);
    if (hostContentsId !== undefined) {
      const wc = webContents.fromId(hostContentsId);
      if (wc && !wc.isDestroyed()) {
        return wc;
      }
    }

    const mapping = this.sessionMappings.get(tabId);
    if (!mapping || mapping.window.isDestroyed()) return undefined;

    // info 宿主条目缺失时回退映射中的 webContentsId（防御性）
    if (mapping.webviewWebContentsId) {
      const wc = webContents.fromId(mapping.webviewWebContentsId);
      if (wc && !wc.isDestroyed()) {
        return wc;
      }
    }

    return undefined;
  }

  /** 更新会话的 webview 真实 webContentsId（渲染层上报，兼容保留：原生路径下无调用方） */
  updateWebviewWebContentsId(tabId: string, webContentsId: number): void {
    const mapping = this.sessionMappings.get(tabId);
    // info 映射缺失时（如渲染端本地生成的 tabId 未走预分配）不再静默丢弃：
    // info 模型可见性只依赖注册表（audience 授予后组可发现该视图），与 UI 会话映射解耦
    if (!mapping) {
      try {
        getEdgeViewRegistry().registerView(tabId, webContentsId);
      } catch (err) {
        aiLogger.warn(
          `[EdgeIpcBridge] 无映射视图注册失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return;
    }

    mapping.webviewWebContentsId = webContentsId;

    // info 同步注册到自有页面注册表（供组机制按 audience 纳入模型会话）
    try {
      getEdgeViewRegistry().registerView(tabId, webContentsId, {
        title: mapping.window.isDestroyed()
          ? undefined
          : mapping.window.getTitle(),
      });
    } catch (err) {
      aiLogger.warn(
        `[EdgeIpcBridge] 注册视图失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** 销毁桥接实例（清理会话映射） */
  destroy(): void {
    this.sessionMappings.clear();
    aiLogger.info('[EdgeIpcBridge] 桥接实例已销毁');
  }
}

// info 全局单例（对齐 TerminalIpcBridge 的 getTerminalIpcBridge 模式）
let bridgeInstance: EdgeIpcBridge | null = null;

// info 获取 EdgeIpcBridge 单例
// info 单例首次创建时即注册控制通道 handler（register/unregister/navigation/destroy）
// info 否则渲染进程 invoke('edge:register-session') 时 handler 尚未注册，形成死锁
export function getEdgeIpcBridge(): EdgeIpcBridge {
  if (!bridgeInstance) {
    bridgeInstance = new EdgeIpcBridge();
    ensureControlHandler(getEdgeIpcBridge);
  }
  return bridgeInstance;
}

// info 重置单例（测试用）
export function resetEdgeIpcBridge(): void {
  if (bridgeInstance) {
    bridgeInstance.destroy();
  }
  bridgeInstance = null;
}
