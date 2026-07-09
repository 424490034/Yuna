import { BrowserWindow, ipcMain, webContents, type WebContents } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import { aiLogger } from '../../../../logger';
import { EDGE_IPC_CHANNEL, IPC_TIMEOUT_MS_BY_ACTION } from './edgeIpcTypes';
import type {
  EdgeIpcRequest,
  EdgeIpcActionResponse,
  EdgeIpcScreenshotResponse,
  EdgeIpcResponse,
  PendingRequest,
  SessionMapping,
} from './edgeIpcTypes';
import type {
  InteractiveElementEntry,
  PageActionResponse,
} from '../types';
import { ensureControlHandler } from './edgeIpcControlHandler';
// info F41: AutoPilot 桥接（替代 PageControllerBridge 的注入缓存清理）
import { autoPilotBridge } from '../autoPilotBridge';

/** EdgeIpcBridge — Edge 页面操作 IPC 桥接单例，对齐 TerminalIpcBridge 设计模式 */
export class EdgeIpcBridge {
  // info 待处理请求映射（requestId → PendingRequest）
  private pendingRequests = new Map<string, PendingRequest>();
  // info 会话 → 标签页映射（conversationId → SessionMapping）
  private sessionMappings = new Map<string, SessionMapping>();
  // info 已注册 IPC 监听器标志（懒注册，避免重复）
  private listenerRegistered = false;
  // info 后端预分配的 tabKey 集合（前端创建 tab 时先通过 IPC 获取，后端提前知晓）
  private reservedTabKeys = new Set<string>();
  // info 新 tab 等待回调 Map（I3 修复：按 fromTabId 隔离，避免并发新 tab 等待互相覆盖）
  private newTabWaiters = new Map<
    string,
    { resolve: (tabId: string) => void }
  >();
  // info createTab 等待 session 注册回调 Map（F41 修复：createTab IPC 链路断裂，等待 renderer 注册 session）
  private pendingCreateTabs = new Map<
    string,
    { resolve: () => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();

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
    // info 通知等待新 tab 的调用方（I3 修复：遍历所有 waiter，跳过触发方自身）
    for (const [fromTabId, waiter] of this.newTabWaiters) {
      if (conversationId !== fromTabId) {
        this.newTabWaiters.delete(fromTabId);
        waiter.resolve(conversationId);
      }
    }
    // info F41 修复：解析等待该 tabId 的 createTab pending promise
    const pendingCreateTab = this.pendingCreateTabs.get(conversationId);
    if (pendingCreateTab) {
      clearTimeout(pendingCreateTab.timer);
      this.pendingCreateTabs.delete(conversationId);
      pendingCreateTab.resolve();
    }

    this.ensureListener();
    this.ensureControlHandler();
    aiLogger.info(
      `[EdgeIpcBridge] 会话已注册: conversationId=${conversationId}`,
    );
  }

  /** 等待新 tab 注册（_blank 点击后使用，替代轮询） */
  waitForNewTabSession(fromTabId: string, timeoutMs = 5000): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.newTabWaiters.delete(fromTabId);
        reject(new Error('新 tab 注册超时'));
      }, timeoutMs);
      this.newTabWaiters.set(fromTabId, {
        resolve: (tabId) => {
          clearTimeout(timer);
          resolve(tabId);
        },
      });
    });
  }

  /** 注销会话（清理相关待处理请求、映射与注入缓存） */
  unregisterSession(conversationId: string): void {
    const mapping = this.sessionMappings.get(conversationId);
    // info 清理 PageController 注入缓存（避免 webContents id 复用时误判为已注入）
    if (mapping?.webviewWebContentsId) {
      autoPilotBridge.removeInjected(mapping.webviewWebContentsId);
    }
    this.sessionMappings.delete(conversationId);
    // info 清理该会话的待处理请求
    for (const [requestId, pending] of this.pendingRequests) {
      if (requestId.startsWith(`${conversationId}-`)) {
        clearTimeout(pending.timer);
        pending.reject(new Error('Edge 会话已关闭'));
        this.pendingRequests.delete(requestId);
      }
    }
    aiLogger.info(
      `[EdgeIpcBridge] 会话已注销: conversationId=${conversationId}`,
    );
  }

  /** 执行页面操作（点击/输入/滚动/选择/悬停/按键/文本提取/元素详情获取） */
  async executeAction(
    conversationId: string,
    payload: Omit<EdgeIpcRequest, 'requestId'>,
    abortSignal?: AbortSignal,
  ): Promise<{
    result: PageActionResponse;
    perceivedElements?: InteractiveElementEntry[];
  }> {
    const mapping = this.sessionMappings.get(conversationId);
    if (!mapping || mapping.window.isDestroyed()) {
      throw new Error(`会话 ${conversationId} 对应的 Edge 窗口不可用`);
    }

    const targetWebContents = mapping.activeWebContents;
    if (targetWebContents.isDestroyed()) {
      throw new Error(`会话 ${conversationId} 对应的 webContents 已销毁`);
    }

    const requestId = `${conversationId}-${uuidv4()}`;
    // info 按操作类型选择超时
    const timeoutMs = IPC_TIMEOUT_MS_BY_ACTION[payload.action] ?? 5_000;

    return new Promise((resolve, reject) => {
      // info 设置超时
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(
          new Error(
            `页面操作超时 (${timeoutMs / 1000}s, action=${payload.action})`,
          ),
        );
      }, timeoutMs);

      // info abortSignal 支持：用户取消时立即 reject + 清理（B4 修复）
      const onAbort = () => {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        reject(new Error(`页面操作已取消 (action=${payload.action})`));
      };
      if (abortSignal) {
        if (abortSignal.aborted) {
          onAbort();
          return;
        }
        abortSignal.addEventListener('abort', onAbort, { once: true });
      }

      this.pendingRequests.set(requestId, {
        resolve: (value: unknown) => {
          clearTimeout(timer);
          if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
          (resolve as (value: unknown) => void)(value);
        },
        reject: (err: unknown) => {
          clearTimeout(timer);
          if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
          reject(err);
        },
        timer,
        targetWebContentsId: targetWebContents.id,
      });

      // info 发送操作请求到 renderer（使用字符串字面量，对齐 TerminalIpcBridge）
      mapping.window.webContents.send(EDGE_IPC_CHANNEL.ACTION_REQUEST, {
        ...payload,
        requestId,
      } as EdgeIpcRequest);
    });
  }

  /** 捕获 WebView 当前可视区域截图（F37 新增，供 page_screenshot 工具调用） */
  async captureScreenshot(
    conversationId: string,
    abortSignal?: AbortSignal,
  ): Promise<{ dataUrl: string; width: number; height: number }> {
    const mapping = this.sessionMappings.get(conversationId);
    if (!mapping || mapping.window.isDestroyed()) {
      throw new Error(`会话 ${conversationId} 对应的 Edge 窗口不可用`);
    }

    const targetWebContents = mapping.activeWebContents;
    if (targetWebContents.isDestroyed()) {
      throw new Error(`会话 ${conversationId} 对应的 webContents 已销毁`);
    }

    const requestId = `${conversationId}-${uuidv4()}`;
    const timeoutMs = IPC_TIMEOUT_MS_BY_ACTION.screenshot;

    return new Promise((resolve, reject) => {
      // info 设置超时
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`页面截图超时 (${timeoutMs / 1000}s)`));
      }, timeoutMs);

      // info abortSignal 支持：用户取消时立即 reject + 清理（B4 修复）
      const onAbort = () => {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        reject(new Error('页面截图已取消'));
      };
      if (abortSignal) {
        if (abortSignal.aborted) {
          onAbort();
          return;
        }
        abortSignal.addEventListener('abort', onAbort, { once: true });
      }

      this.pendingRequests.set(requestId, {
        resolve: (value: unknown) => {
          clearTimeout(timer);
          if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
          (resolve as (value: unknown) => void)(value);
        },
        reject: (err: unknown) => {
          clearTimeout(timer);
          if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
          reject(err);
        },
        timer,
        targetWebContentsId: targetWebContents.id,
      });

      // info 发送截图请求到 renderer
      mapping.window.webContents.send(EDGE_IPC_CHANNEL.SCREENSHOT_REQUEST, {
        requestId,
        action: 'screenshot',
      } as EdgeIpcRequest);
    });
  }

  /** 设置/移除 AI 操作遮罩（已弃用，现为空操作） */
  async setMask(_conversationId: string, _visible: boolean): Promise<void> {
    // info 遮罩功能已移除（遮挡了页面点击），保留空方法避免调用方报错
  }

  /** 高亮元素索引标签（在页面上贴 [index] 标签，对齐 page-agent highlight） */
  async highlightElements(
    conversationId: string,
    elements: Array<{
      index: number;
      selector?: string;
      boundingRect?: { x: number; y: number; width: number; height: number };
      isDangerous?: boolean;
    }>,
  ): Promise<void> {
    const { result } = await this.executeAction(conversationId, {
      action: 'highlight',
      highlightElements: elements,
      highlightRemove: false,
    });
    if (!result || (result as { success?: boolean }).success === false) {
      aiLogger.warn(`[EdgeIpcBridge] highlightElements 未成功`);
    }
  }

  /** 移除元素高亮（webview 已卸载时静默跳过 — 页面都没了高亮自然不存在） */
  async clearHighlight(conversationId: string): Promise<void> {
    try {
      const { result } = await this.executeAction(conversationId, {
        action: 'highlight',
        highlightRemove: true,
      });
      if (!result || (result as { success?: boolean }).success === false) {
        aiLogger.warn(`[EdgeIpcBridge] clearHighlight 未成功`);
      }
    } catch (err) {
      // info WEBVIEW_NOT_READY / 窗口不可用 = webview 已卸载，高亮已随 DOM 消失，静默跳过
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('WEBVIEW_NOT_READY') || msg.includes('不可用')) {
        return;
      }
      throw err;
    }
  }

  // ===== P2-3 新增：Tab 管理 =====

  /** 切换到指定 tab（前端 Redux 切换激活 tab + webview） */
  async switchTab(tabId: string): Promise<void> {
    let mapping = this.sessionMappings.get(tabId);

    // info F41 修复：session 可能尚未注册（createTab 后台模式 + 注册延迟），等待最多 5s
    if (!mapping) {
      const start = Date.now();
      while (Date.now() - start < 5000) {
        await new Promise((r) => setTimeout(r, 200));
        mapping = this.sessionMappings.get(tabId);
        if (mapping) break;
      }
    }

    if (!mapping || mapping.window.isDestroyed()) {
      throw new Error(`切换 tab 失败：会话 ${tabId} 对应的 Edge 窗口不可用`);
    }
    mapping.window.webContents.send(EDGE_IPC_CHANNEL.TAB_SWITCH, { tabId });
    aiLogger.info(`[EdgeIpcBridge] 切换 tab: ${tabId}`);
  }

  /** 关闭指定 tab（前端 Redux 关闭 tab + 清理资源） */
  async closeTab(tabId: string): Promise<void> {
    const mapping = this.sessionMappings.get(tabId);
    if (mapping && !mapping.window.isDestroyed()) {
      mapping.window.webContents.send(EDGE_IPC_CHANNEL.TAB_CLOSE, { tabId });
    }
    // info 无论是否发送成功，都清理 session
    this.unregisterSession(tabId);
    aiLogger.info(`[EdgeIpcBridge] 关闭 tab: ${tabId}`);
  }

  /** 创建新 tab（前端 Redux 新建 tab + 注册 session） */
  async createTab(url: string, background = false): Promise<{ tabId: string }> {
    const tabId = this.reserveTabKey();
    // info 向所有已注册的 window 发送创建请求（通常只有一个 EdgeBrowserWindow）
    for (const [, mapping] of this.sessionMappings) {
      if (!mapping.window.isDestroyed()) {
        mapping.window.webContents.send(EDGE_IPC_CHANNEL.TAB_CREATE, {
          tabId,
          url,
          background,
        });
        break;
      }
    }
    aiLogger.info(
      `[EdgeIpcBridge] 创建 tab: tabId=${tabId}, url=${url}, background=${background}`,
    );

    // info F41 修复：非后台 tab 等待 renderer 注册 session（最多 15s），确保 switchTab 等后续操作可用
    if (!background) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pendingCreateTabs.delete(tabId);
          reject(new Error(`创建 tab 超时（15s）：renderer 未在时限内注册 session, tabId=${tabId}`));
        }, 15000);
        this.pendingCreateTabs.set(tabId, { resolve, reject, timer });
      });
    }

    return { tabId };
  }

  /** 处理来自 renderer 的 IPC 响应（单一监听器，通过 requestId 分发） */
  private handleIpcResponse(
    event: Electron.IpcMainEvent,
    response: EdgeIpcResponse,
  ): void {
    const { requestId, success, error } = response;
    const pending = this.pendingRequests.get(requestId);

    if (!pending) {
      return; // info 可能已超时被清理
    }

    // info 安全校验：验证响应来源 webContents 是否匹配请求的目标 webContents
    if (event.sender.id !== pending.targetWebContentsId) {
      aiLogger.warn(
        `[EdgeIpcBridge] IPC 响应来源 webContents 不匹配: ` +
          `expected webContentsId=${pending.targetWebContentsId}, got webContentsId=${event.sender.id}, requestId=${requestId}`,
      );
      return; // info 忽略来自非目标 webContents 的响应
    }

    clearTimeout(pending.timer);
    this.pendingRequests.delete(requestId);

    if (!success) {
      pending.reject(new Error(error || '页面操作失败'));
      return;
    }

    // info 分发操作结果（PERCEIVE_RESULT 已移除，统一走 action 响应）
    // info EdgeIpcActionResponse
    const actionResponse = response as EdgeIpcActionResponse;
    pending.resolve({
      result: actionResponse.result,
      perceivedElements: actionResponse.perceivedElements,
    });
  }

  /** 处理来自 renderer 的截图 IPC 响应（F37 新增，独立分发避免影响 action/perceive 分发逻辑） */
  private handleScreenshotResponse(
    event: Electron.IpcMainEvent,
    response: EdgeIpcScreenshotResponse,
  ): void {
    const { requestId, success, error } = response;
    const pending = this.pendingRequests.get(requestId);

    if (!pending) {
      return; // info 可能已超时被清理
    }

    // info 安全校验：响应来源 webContents 必须匹配请求的目标 webContents
    if (event.sender.id !== pending.targetWebContentsId) {
      aiLogger.warn(
        `[EdgeIpcBridge] 截图响应来源 webContents 不匹配: ` +
          `expected webContentsId=${pending.targetWebContentsId}, got webContentsId=${event.sender.id}, requestId=${requestId}`,
      );
      return;
    }

    clearTimeout(pending.timer);
    this.pendingRequests.delete(requestId);

    if (!success) {
      pending.reject(new Error(error || '页面截图失败'));
      return;
    }

    if (!response.filePath) {
      pending.reject(new Error('页面截图返回空结果'));
      return;
    }

    pending.resolve({
      filePath: response.filePath,
      width: response.width ?? 0,
      height: response.height ?? 0,
    });
  }

  /** 确保 IPC 响应监听器已注册（懒注册，单一监听器 + Map 分发） */
  private ensureListener(): void {
    if (this.listenerRegistered) {
      return;
    }
    // info 单一监听器：所有响应通过 pendingRequests Map 分发
    ipcMain.on(
      EDGE_IPC_CHANNEL.ACTION_RESULT,
      this.handleIpcResponse.bind(this),
    );
    // info 截图响应走独立 handler（F37 新增）
    ipcMain.on(
      EDGE_IPC_CHANNEL.SCREENSHOT_RESULT,
      this.handleScreenshotResponse.bind(this),
    );
    this.listenerRegistered = true;
    aiLogger.info(
      '[EdgeIpcBridge] IPC 响应监听器已注册（单一监听器 + Map 分发）',
    );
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
   *  仅返回 webview 的真实 webContents（由渲染进程通过 edge:update-webview-contents 更新）。
   *  webviewWebContentsId 未就绪时返回 undefined（不回退到 event.sender，避免 IIFE 注入到渲染进程）。
   */
  getTabWebContents(tabId: string): import('electron').WebContents | undefined {
    const mapping = this.sessionMappings.get(tabId);
    if (!mapping || mapping.window.isDestroyed()) return undefined;

    // info 仅使用 webview 的真实 webContentsId（不回退到 event.sender）
    if (mapping.webviewWebContentsId) {
      const wc = webContents.fromId(mapping.webviewWebContentsId);
      if (wc && !wc.isDestroyed()) {
        return wc;
      }
    }

    // info webviewWebContentsId 未就绪或已销毁 → 返回 undefined（不回退到渲染进程）
    return undefined;
  }

  /** 更新会话的 webview 真实 webContentsId（渲染进程确认 webview 就绪后调用） */
  updateWebviewWebContentsId(tabId: string, webContentsId: number): void {
    const mapping = this.sessionMappings.get(tabId);
    if (!mapping) return;

    // info 清理旧的 webContentsId 注入缓存（webview 重建场景）
    if (mapping.webviewWebContentsId && mapping.webviewWebContentsId !== webContentsId) {
      autoPilotBridge.removeInjected(mapping.webviewWebContentsId);
    }

    mapping.webviewWebContentsId = webContentsId;

    // info 监听 webview webContents 销毁，自动清理注入缓存
    const wc = webContents.fromId(webContentsId);
    if (wc && !wc.isDestroyed()) {
      wc.once('destroyed', () => {
        autoPilotBridge.removeInjected(webContentsId);
        if (mapping.webviewWebContentsId === webContentsId) {
          mapping.webviewWebContentsId = undefined;
        }
      });
    }
  }

  /** 销毁桥接实例（清理所有待处理请求与会话映射） */
  destroy(): void {
    for (const [, pending] of this.pendingRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error('IPC 桥接已销毁'));
    }
    this.pendingRequests.clear();
    // info F41 修复：清理等待 createTab session 注册的 pending promise
    for (const [, pending] of this.pendingCreateTabs) {
      clearTimeout(pending.timer);
      pending.reject(new Error('IPC 桥接已销毁'));
    }
    this.pendingCreateTabs.clear();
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
