import { BrowserWindow, ipcMain, webContents, type IpcMainEvent, type WebContents } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import { aiLogger } from '../../../../logger';
import { EDGE_IPC_CHANNEL, EDGE_CONTROL_CHANNEL } from './edgeIpcTypes';
import type { SessionMapping } from './edgeIpcTypes';
import { ensureControlHandler } from './edgeIpcControlHandler';
// info 新内核：自有页面注册表（接收 edge:view-register 上报，零旧代码）
import { getEdgeViewRegistry } from '../edgePlaywright/edgeViewRegistry';

// info 校验视图注册来源：仅接受宿主 Edge 窗口渲染进程主 frame 的上报，且目标为真实 webview。
// info 拒绝 iframe/内嵌页面伪造与任意 webContentsId，避免污染视图注册表或诱导 audience 授予。
function isTrustedViewRegisterSender(event: IpcMainEvent, webContentsId: number): boolean {
  if (!event.sender || event.sender.isDestroyed()) {
    return false;
  }
  // info 仅接受主 frame 上报（拒绝 iframe/内嵌页面伪造）
  if (event.senderFrame !== event.sender.mainFrame) {
    return false;
  }
  // info 目标必须解析为真实存在的 webview webContents（防止注册任意内容）
  const target = webContents.fromId(webContentsId);
  return Boolean(target && !target.isDestroyed() && target.getType() === 'webview');
}

/** EdgeIpcBridge — Edge 页面 IPC 桥接单例，对齐 TerminalIpcBridge 设计模式 */
export class EdgeIpcBridge {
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

  /** 注销会话（清理相关映射与注入缓存） */
  unregisterSession(conversationId: string): void {
    // info 新内核无 IIFE 注入缓存（零旧代码），无需 removeInjected
    this.sessionMappings.delete(conversationId);
    aiLogger.info(
      `[EdgeIpcBridge] 会话已注销: conversationId=${conversationId}`,
    );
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

  /** 确保 IPC 监听器已注册（懒注册，仅视图注册上报） */
  private ensureListener(): void {
    if (this.listenerRegistered) {
      return;
    }
    // info 新内核：视图注册上报（edge:view-register）→ 转发至 EdgeViewRegistry
    ipcMain.on(
      EDGE_CONTROL_CHANNEL.VIEW_REGISTER,
      (
        event,
        payload: {
          tabId: string;
          webContentsId: number;
          title?: string;
          url?: string;
        },
      ) => {
        // info 安全校验：仅接受受信宿主渲染进程主 frame 对真实 webview 的注册
        if (!isTrustedViewRegisterSender(event, payload.webContentsId)) {
          aiLogger.warn(
            `[EdgeIpcBridge] 拒绝非受信视图注册来源: tabId=${payload.tabId}, senderUrl=${event.senderFrame?.url ?? 'unknown'}`,
          );
          return;
        }
        try {
          getEdgeViewRegistry().registerView(payload.tabId, payload.webContentsId, {
            title: payload.title,
            url: payload.url,
          });
        } catch (err) {
          aiLogger.warn(
            `[EdgeIpcBridge] 视图注册失败: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      },
    );
    this.listenerRegistered = true;
    aiLogger.info('[EdgeIpcBridge] IPC 监听器已注册（视图注册上报）');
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

    // info 新内核无 IIFE 注入缓存，无需 removeInjected（webview 重建无需清理）

    mapping.webviewWebContentsId = webContentsId;

    // info 新内核：同步注册到自有页面注册表（供组机制按 audience 纳入模型会话）
    // info 渲染层在 dom-ready 上报 webContentsId 时一并完成注册，无需额外通道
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

    // info 监听 webview webContents 销毁（新内核由注册表自动清理视图）
    const wc = webContents.fromId(webContentsId);
    if (wc && !wc.isDestroyed()) {
      wc.once('destroyed', () => {
        if (mapping.webviewWebContentsId === webContentsId) {
          mapping.webviewWebContentsId = undefined;
        }
      });
    }
  }

  /** 销毁桥接实例（清理等待 createTab 的 pending 与会话映射） */
  destroy(): void {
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
