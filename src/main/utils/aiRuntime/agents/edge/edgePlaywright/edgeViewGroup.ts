// info edgeViewGroup：组机制（对齐 VS Code BrowserViewGroup，零旧代码）
// info 定位：一个组等价于一个独立 CDP "browser" 端点，将若干满足组过滤条件的视图
// info 聚合为可供 CDP 客户端（Playwright）访问的目标集合。
// info 职责：视图动态进出（按 audience 过滤）、子目标注册、browser 上下文管理、CDP 消息路由。
// info 会话合成与 connectOverCDP 传输层由 edgePlaywrightService（Task 8）接入本组消息面。

import type { WebContents } from 'electron';
import { BrowserWindow } from 'electron';
import { aiLogger } from '../../../../logger';
import {
  EdgeCdpRequest,
  EdgeCdpResponse,
  EdgeCdpEventMessage,
  EdgeViewGroupFilter,
  EdgeViewGroupLike,
  EdgeCDPTargetInfo,
  isEdgeCdpRequest,
  matchesEdgeViewGroupFilter,
  EDGE_CDP_MESSAGE_INVALID,
} from './types';
import { EdgeViewDebugger } from './edgeViewDebugger';
import { EdgeViewCDPTarget } from './edgeViewCDPTarget';
import { EdgeViewRegistry, EdgeRegistryView } from './edgeViewRegistry';

// info 组依赖注入：注册表 + 视图 debugger 工厂 + 视图创建/销毁（由服务层或调用方提供）
export interface EdgeViewGroupDeps {
  readonly registry: EdgeViewRegistry;
  // info 为单个视图 webContents 创建其专属 debugger
  readonly createDebugger: (webContents: WebContents) => EdgeViewDebugger;
  // info 在组内新建视图（返回 tabId，登录注册表）
  readonly createView?: (url: string, browserContextId?: string) => Promise<string>;
  // info 销毁视图
  readonly destroyView?: (tabId: string) => Promise<void>;
}

// info 浏览器窗口边界（Browser.getWindowForTarget 返回结构）
export interface EdgeWindowBounds {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly windowState: string;
}

// info 组级消息监听
type MessageListener = (message: EdgeCdpResponse | EdgeCdpEventMessage) => void;
type GenericListener = () => void;

// info 一个视图组：管理视图目标集合与浏览器级上下文，并作为 CDP browser 端点
export class EdgeViewGroup implements EdgeViewGroupLike {
  readonly id: string;

  private readonly deps: EdgeViewGroupDeps;
  private readonly filter: EdgeViewGroupFilter;

  private readonly viewTargets = new Map<string, EdgeViewCDPTarget>();
  private readonly debuggerByTab = new Map<string, EdgeViewDebugger>();
  private readonly sessionTargets = new Map<string, EdgeViewCDPTarget>();
  private readonly pendingViewAdditions = new Map<string, Promise<void>>();
  // info 合成会话 id 表：Electron 根 session 即页面 session，为 Playwright 提供唯一 child session 标识
  private readonly syntheticSessionByTab = new Map<string, string>();
  // info 真实主 frame id 表：getFrameTree 捕获后用于帧 id 改写（Playwright 侧主 frame id == tabId）
  private readonly mainFrameIdByTab = new Map<string, string>();
  private readonly knownContextIds = new Set<string>();
  private readonly ownedContextIds = new Set<string>();

  private readonly onDidDestroyListeners = new Set<GenericListener>();
  private readonly onCDPMessageListeners = new Set<MessageListener>();
  private isActive = false;
  private disposed = false;

  constructor(id: string, filter: EdgeViewGroupFilter, deps: EdgeViewGroupDeps) {
    this.id = id;
    this.filter = filter;
    this.deps = deps;
    // info 监听注册表：新视图创建/audience 变更 → 按过滤条件动态进出组
    this.deps.registry.onDidCreateView((view: EdgeRegistryView) => {
      if (this.isActive && !this.disposed) {
        void this._reconcileView(view).catch(() => {
          /* 视图协调失败不阻断组 */
        });
      }
    });
    this.deps.registry.onDidChangeAudience(({ tabId, audiences }) => {
      const view = this.deps.registry.getWebContents(tabId);
      if (view && this.isActive && !this.disposed) {
        void this._reconcileView({ tabId, webContents: view, audiences }).catch(() => {
          /* 视图协调失败不阻断组 */
        });
      }
    });
    this.deps.registry.onDidDestroyView((tabId: string) => {
      void this.removeView(tabId);
    });
  }

  // info 组启动：将当前注册表中满足过滤条件的视图纳入
  async activate(): Promise<void> {
    if (this.isActive || this.disposed) {
      return;
    }
    this.isActive = true;
    await Promise.all(
      this.deps.registry.getAllViews().map((view) => this._reconcileView(view)),
    );
  }

  // info 注册组销毁监听
  onDidDestroy(listener: GenericListener): void {
    this.onDidDestroyListeners.add(listener);
  }

  // info 注册组级 CDP 消息监听
  onCDPMessage(listener: MessageListener): void {
    this.onCDPMessageListeners.add(listener);
  }

  // info 向组级 browser 端点发送一条 CDP 请求
  sendCDPMessage(message: EdgeCdpRequest): void {
    if (!isEdgeCdpRequest(message)) {
      throw new Error(EDGE_CDP_MESSAGE_INVALID);
    }
    // info 异步分发不阻断发送方，但需捕获异常记录日志，避免未处理的 Promise rejection
    this._dispatch(message).catch((err) =>
      aiLogger.warn(
        '[EdgeViewGroup] CDP 消息分发失败',
        err instanceof Error ? err.message : String(err),
      ),
    );
  }

  // info 依据过滤条件动态纳入/移除某视图
  private async _reconcileView(view: EdgeRegistryView): Promise<void> {
    const matches = matchesEdgeViewGroupFilter(view.tabId, view.audiences, this.filter);
    if (matches) {
      await this.addView(view.tabId);
    } else {
      await this.removeView(view.tabId);
    }
  }

  // info 将视图加入组（防并发去重）
  addView(tabId: string): Promise<void> {
    const pending = this.pendingViewAdditions.get(tabId);
    if (pending) {
      return this.viewTargets.has(tabId) ? pending : pending.then(() => this.addView(tabId));
    }
    if (this.viewTargets.has(tabId)) {
      return Promise.resolve();
    }
    const addition = this._addView(tabId).finally(() => {
      if (this.pendingViewAdditions.get(tabId) === addition) {
        this.pendingViewAdditions.delete(tabId);
      }
    });
    this.pendingViewAdditions.set(tabId, addition);
    return addition;
  }

  private async _addView(tabId: string): Promise<void> {
    const webContents = this.deps.registry.getWebContents(tabId);
    if (!webContents) {
      return;
    }
    const debuggerOwner = this.deps.createDebugger(webContents);
    const targetInfo = this.buildTargetInfo(tabId, webContents);
    const target = new EdgeViewCDPTarget(debuggerOwner, targetInfo, tabId);
    this.viewTargets.set(tabId, target);
    this.debuggerByTab.set(tabId, debuggerOwner);

    // info 合成会话 id：Electron 根 session 即页面 session，Playwright 据此建立唯一 child session
    const syntheticSessionId = `edge-view-${tabId}`;
    this.syntheticSessionByTab.set(tabId, syntheticSessionId);
    this.sessionTargets.set(syntheticSessionId, target);

    // info 根消息桥接：真实页面事件改写主 frame id 后以合成会话广播（生命周期事件已由 debugger 处理）
    debuggerOwner.onRootMessage((method, params) => {
      const rewritten = this._rewriteInbound(tabId, method, params);
      if (rewritten !== undefined) {
        this._emit({ method, params: rewritten, sessionId: syntheticSessionId });
      }
    });

    // info 会话→目标映射（消息按 sessionId 路由到对应视图 debugger）
    debuggerOwner.onSessionCreated(({ session }) => {
      this.sessionTargets.set(session.sessionId, target);
    });

    // info 已注册的已知子目标也纳入（OOPIF/worker）
    for (const info of Array.from(debuggerOwner.knownTargets.values())) {
      this.sessionTargets.set(info.targetId, target);
    }

    // info 目标关闭即摘除
    target.onClose(() => {
      this.viewTargets.delete(tabId);
      this.debuggerByTab.delete(tabId);
    });
  }

  // info 从组移除视图（不销毁视图本身，仅解绑）
  async removeView(tabId: string): Promise<void> {
    const target = this.viewTargets.get(tabId);
    if (target) {
      this.viewTargets.delete(tabId);
      this.debuggerByTab.delete(tabId);
      target.dispose();
    }
    // info 清理合成会话与帧映射
    const syntheticSessionId = this.syntheticSessionByTab.get(tabId);
    if (syntheticSessionId) {
      this.sessionTargets.delete(syntheticSessionId);
      this.syntheticSessionByTab.delete(tabId);
    }
    this.mainFrameIdByTab.delete(tabId);
  }

  // info 生成目标信息（attach 前的初始快照）
  private buildTargetInfo(tabId: string, webContents: WebContents): EdgeCDPTargetInfo {
    return {
      targetId: tabId,
      type: 'page',
      title: webContents.getTitle(),
      url: webContents.getURL(),
      attached: false,
      canAccessOpener: false,
      browserContextId: this.defaultContextId,
      edgeViewId: tabId,
    };
  }

  private get defaultContextId(): string {
    return 'default';
  }

  // info 当前组的全部目标信息（供 Target.getTargets 等）
  getTargetInfos(): EdgeCDPTargetInfo[] {
    const infos: EdgeCDPTargetInfo[] = [];
    for (const target of this.viewTargets.values()) {
      infos.push(target.targetInfo);
    }
    return infos;
  }

  // info 可见的 browser context 集合
  getBrowserContexts(): string[] {
    return Array.from(this.knownContextIds);
  }

  // info 浏览器版本信息（Browser.getVersion 合成响应）
  getVersion(): { protocolVersion: string; product: string; revision: string; userAgent: string; jsVersion: string } {
    return {
      protocolVersion: '1.3',
      product: 'Yuna-Edge/0.0.2',
      revision: 'unknown',
      userAgent: 'Electron',
      jsVersion: process.versions.node,
    };
  }

  // info 新建 browser context（记录为组自有 context）
  createBrowserContext(): string {
    const contextId = `edge-ctx-${(this.knownContextIds.size + 1)}`;
    this.knownContextIds.add(contextId);
    this.ownedContextIds.add(contextId);
    return contextId;
  }

  // info 销毁组自有的 browser context（同时摘除所属视图）
  async disposeBrowserContext(browserContextId: string): Promise<void> {
    if (!this.ownedContextIds.has(browserContextId)) {
      throw new Error(`Can only dispose browser contexts created by this group`);
    }
    const tabIds = Array.from(this.viewTargets.keys());
    for (const tabId of tabIds) {
      await this.removeView(tabId);
      if (this.deps.destroyView) {
        await this.deps.destroyView(tabId);
      }
    }
    this.knownContextIds.delete(browserContextId);
    this.ownedContextIds.delete(browserContextId);
  }

  // info 在组内创建新目标（页面）
  async createTarget(url: string, browserContextId?: string): Promise<EdgeViewCDPTarget | undefined> {
    if (browserContextId && !this.knownContextIds.has(browserContextId)) {
      throw new Error(`Unknown browser context ${browserContextId}`);
    }
    if (!this.deps.createView) {
      throw new Error(`Group createView is not configured`);
    }
    const tabId = await this.deps.createView(url, browserContextId);
    await this.addView(tabId);
    return this.viewTargets.get(tabId);
  }

  // info 关闭目标（摘除并交由调用方销毁视图）
  async closeTarget(tabId: string): Promise<boolean> {
    await this.removeView(tabId);
    if (this.deps.destroyView) {
      await this.deps.destroyView(tabId);
    }
    return true;
  }

  // info 计算目标对应窗口边界（Browser.getWindowForTarget 使用）
  getWindowForTarget(tabId: string): { windowId: number; bounds: EdgeWindowBounds } {
    const webContents = this.deps.registry.getWebContents(tabId);
    const win = webContents && !webContents.isDestroyed() ? BrowserWindow.fromWebContents(webContents) : undefined;
    const b = win && !win.isDestroyed() ? win.getBounds() : undefined;
    return {
      windowId: win?.id ?? -1,
      bounds: {
        left: b?.x ?? 0,
        top: b?.y ?? 0,
        width: b?.width ?? 0,
        height: b?.height ?? 0,
        windowState: 'normal',
      },
    };
  }

  // info 分发一条 CDP 请求：浏览器级方法就地处理，会话级透传至目标 debugger 并回传响应
  private async _dispatch(message: EdgeCdpRequest): Promise<void> {
    const method = message.method;
    const params = (message.params ?? {}) as Record<string, unknown>;

    aiLogger.info(
      `[EdgeViewGroup][dispatch] id=${message.id} method=${method} sessionId=${message.sessionId ?? '-'} viewTargets=${this.viewTargets.size} sessionTargets=${this.sessionTargets.size}`,
    );

    // info 浏览器级方法（无 sessionId）
    if (message.sessionId === undefined) {
      if (method === 'Browser.getVersion') {
        this._emit({ id: message.id, result: this.getVersion(), sessionId: message.sessionId });
        return;
      }
      if (method === 'Target.getTargets') {
        this._emit({ id: message.id, result: { targetInfos: this.getTargetInfos() }, sessionId: message.sessionId });
        return;
      }
      if (method === 'Target.getBrowserContexts') {
        this._emit({ id: message.id, result: { browserContextIds: this.getBrowserContexts() }, sessionId: message.sessionId });
        return;
      }
      if (method === 'Target.createBrowserContext') {
        this._emit({ id: message.id, result: { browserContextId: this.createBrowserContext() }, sessionId: message.sessionId });
        return;
      }
      if (method === 'Target.disposeBrowserContext') {
        await this.disposeBrowserContext(String(params.browserContextId));
        this._emit({ id: message.id, result: {}, sessionId: message.sessionId });
        return;
      }
      if (method === 'Target.createTarget') {
        const target = await this.createTarget(
          String(params.url ?? ''),
          params.browserContextId ? String(params.browserContextId) : undefined,
        );
        this._emit({
          id: message.id,
          result: target ? { targetId: target.targetInfo.targetId } : {},
          sessionId: message.sessionId,
        });
        return;
      }
      if (method === 'Browser.getWindowForTarget') {
        const tabId = String((params as { targetId?: unknown }).targetId ?? '');
        this._emit({ id: message.id, result: this.getWindowForTarget(tabId), sessionId: message.sessionId });
        return;
      }
      // info 握手桥接（对齐 PoC 验证路径）：Electron 不产生真实 attachedToTarget，
      // info 拦截 setAutoAttach 返回空结果并合成各视图的 Target.attachedToTarget 事件
      if (method === 'Target.setAutoAttach') {
        this._emit({ id: message.id, result: {}, sessionId: message.sessionId });
        setImmediate(() => this._emitSyntheticAttached());
        return;
      }
      if (method === 'Target.getTargetInfo') {
        const targetId = String((params as { targetId?: unknown }).targetId ?? '');
        const target = targetId ? this.viewTargets.get(targetId) : this._firstTarget();
        this._emit({
          id: message.id,
          result: target ? { targetInfo: this._buildPlaywrightTargetInfo(target) } : {},
          sessionId: message.sessionId,
        });
        return;
      }
      if (method === 'Target.attachToBrowserTarget') {
        // info 浏览器级 CDP session 在 Electron 无真实 browser target：返回独立合成 sessionId
        const sessionId = `edge-browser-${this.id}`;
        const target = this._firstTarget();
        if (target) {
          this.sessionTargets.set(sessionId, target);
        }
        this._emit({ id: message.id, result: { sessionId }, sessionId: message.sessionId });
        return;
      }
      if (method === 'Target.attachToTarget') {
        // info Electron 不支持真实 attach；返回目标唯一合成 sessionId（避免覆写页面会话），命令仍走视图根 session
        const targetId = String((params as { targetId?: unknown }).targetId ?? '');
        const target = this.viewTargets.get(targetId) ?? this._firstTarget();
        const sessionId = target ? `edge-cdp-${target.edgeViewId}` : `edge-cdp-${this.id}`;
        if (target) {
          this.sessionTargets.set(sessionId, target);
        }
        this._emit({ id: message.id, result: { sessionId }, sessionId: message.sessionId });
        return;
      }
      if (method === 'Target.detachFromTarget') {
        this._emit({ id: message.id, result: {}, sessionId: message.sessionId });
        return;
      }
      if (method === 'Browser.setDownloadBehavior' || method === 'Browser.setIgnoreHTTPSErrors') {
        // info Electron 无 context 级下载行为/证书忽略设置，静默接受以免默认上下文初始化 Promise.all 失败
        this._emit({ id: message.id, result: {}, sessionId: message.sessionId });
        return;
      }
    }

    // info 会话级命令：路由到持有该 session 的目标 debugger
    const target = message.sessionId ? this.sessionTargets.get(message.sessionId) : undefined;
    if (target) {
      // info 拦截 getTargetInfo：返回带 edgeViewId 的视图目标信息（供 Playwright 侧 Page↔viewId 匹配）
      if (message.method === 'Target.getTargetInfo') {
        this._emit({
          id: message.id,
          result: { targetInfo: this._buildPlaywrightTargetInfo(target) },
          sessionId: message.sessionId,
        });
        return;
      }
      // info 浏览器 session 上的 attach/detach：Playwright 的 newCDPSession 在 browser session
      // info 上发 Target.attachToTarget；Electron 无真实 target 会话，返回目标唯一合成 sessionId，
      // info 后续命令仍经视图根 session 执行（避免透传原生错误 "No target with given id found"）
      if (message.method === 'Target.attachToTarget') {
        const attachTargetId = String((message.params as { targetId?: unknown } | undefined)?.targetId ?? '');
        const attachTarget = this.viewTargets.get(attachTargetId) ?? target;
        const cdpSessionId = `edge-cdp-${attachTarget.edgeViewId}`;
        this.sessionTargets.set(cdpSessionId, attachTarget);
        this._emit({ id: message.id, result: { sessionId: cdpSessionId }, sessionId: message.sessionId });
        return;
      }
      if (message.method === 'Target.detachFromTarget') {
        this._emit({ id: message.id, result: {}, sessionId: message.sessionId });
        return;
      }
      if (message.method === 'Target.attachToBrowserTarget') {
        const browserSessionId = `edge-browser-${this.id}`;
        this.sessionTargets.set(browserSessionId, target);
        this._emit({ id: message.id, result: { sessionId: browserSessionId }, sessionId: message.sessionId });
        return;
      }
      const debuggerOwner = this.debuggerByTab.get(target.edgeViewId);
      if (debuggerOwner) {
        try {
          // info 合成会话走根 session（Electron 根 session 即页面 session），真实子会话保留原 sessionId
          const isSynthetic = this._isSyntheticSession(message.sessionId);
          const realSessionId = isSynthetic ? undefined : message.sessionId;
          // info 出站 frameId 反写：Playwright 侧主 frame id == tabId，还原为 Electron 真实 frame id
          const outgoing = isSynthetic
            ? this._rewriteOutgoing(target.edgeViewId, message.method, message.params)
            : message.params;
          const raw = await debuggerOwner.sendCommand(message.method, outgoing, realSessionId);
          // info 响应帧 id 改写与主 frame 捕获（getFrameTree / Page.navigate）
          const result = this._rewriteResult(target.edgeViewId, message.method, raw);
          this._emit({ id: message.id, result, sessionId: message.sessionId });
        } catch (err) {
          this._emit({
            id: message.id,
            error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
            sessionId: message.sessionId,
          });
        }
        return;
      }
    }

    // info 无法路由：返回错误响应
    this._emit({
      id: message.id,
      error: { code: -32601, message: `Command ${method} not handled by group` },
      sessionId: message.sessionId,
    });
  }

  // info 取组内第一个视图目标（getTargetInfo 无参 / attachToBrowserTarget 兜底）
  private _firstTarget(): EdgeViewCDPTarget | undefined {
    return Array.from(this.viewTargets.values())[0];
  }

  // info 是否为组桥接层分配的合成会话 id（edge-view- / edge-browser- / edge-cdp-）
  private _isSyntheticSession(sessionId: string | undefined): boolean {
    return sessionId !== undefined && sessionId.startsWith('edge-');
  }

  // info 合成 attachedToTarget 目标信息（附加态固定 true，供 Playwright 建立 CRPage）
  private _buildPlaywrightTargetInfo(target: EdgeViewCDPTarget): EdgeCDPTargetInfo {
    return { ...target.targetInfo, attached: true };
  }

  // info 组响应 setAutoAttach 后为每个视图合成 attachedToTarget 事件，让 Playwright 感知到视图目标
  private _emitSyntheticAttached(): void {
    for (const target of this.viewTargets.values()) {
      const syntheticSessionId = this.syntheticSessionByTab.get(target.edgeViewId);
      if (!syntheticSessionId) {
        continue;
      }
      this._emit({
        method: 'Target.attachedToTarget',
        params: {
          sessionId: syntheticSessionId,
          waitingForDebugger: false,
          targetInfo: this._buildPlaywrightTargetInfo(target),
        },
      });
    }
  }

  // info 入站消息主 frame id 改写：真实 frameId → tabId（对齐 Playwright 主 frame id == target id 假设）
  private _rewriteInbound(tabId: string, method: string, params: unknown): unknown {
    if (!this._isPageDomainEvent(method)) {
      return undefined;
    }
    const realFrameId = this.mainFrameIdByTab.get(tabId);
    if (!realFrameId || !params || typeof params !== 'object') {
      return params;
    }
    const p = JSON.parse(JSON.stringify(params)) as Record<string, unknown>;
    const frame = p.frame as Record<string, unknown> | undefined;
    const context = p.context as Record<string, unknown> | undefined;
    const auxData = context?.auxData as Record<string, unknown> | undefined;
    if (typeof p.frameId === 'string' && p.frameId === realFrameId) {
      p.frameId = tabId;
    }
    if (frame && frame.id === realFrameId) {
      frame.id = tabId;
    }
    if (frame && typeof frame.parentId === 'string' && frame.parentId === realFrameId) {
      frame.parentId = tabId;
    }
    if (auxData && typeof auxData.frameId === 'string' && auxData.frameId === realFrameId) {
      auxData.frameId = tabId;
    }
    return p;
  }

  // info 出站命令 frameId 反写：Playwright 侧 tabId → Electron 真实 frame id
  private _rewriteOutgoing(tabId: string, _method: string, params: unknown): unknown {
    const realFrameId = this.mainFrameIdByTab.get(tabId);
    if (!realFrameId || !params || typeof params !== 'object') {
      return params;
    }
    const p = params as Record<string, unknown>;
    if (typeof p.frameId === 'string' && p.frameId === tabId) {
      return { ...p, frameId: realFrameId };
    }
    return params;
  }

  // info 响应帧 id 改写：getFrameTree 捕获真实主 frame id 并改写为 tabId，Page.navigate 响应同步改写
  private _rewriteResult(tabId: string, method: string, result: unknown): unknown {
    if (!result || typeof result !== 'object') {
      return result;
    }
    if (method === 'Page.getFrameTree') {
      const frameTree = (result as { frameTree?: { frame?: { id?: string; parentId?: string } } }).frameTree;
      if (!frameTree?.frame?.id) {
        return result;
      }
      this.mainFrameIdByTab.set(tabId, frameTree.frame.id);
      const cloned = JSON.parse(JSON.stringify(result)) as { frameTree?: unknown };
      this._rewriteFrameTree(cloned.frameTree, tabId, frameTree.frame.id);
      return cloned;
    }
    if (method === 'Page.navigate') {
      const realFrameId = this.mainFrameIdByTab.get(tabId);
      const r = result as { frameId?: unknown };
      if (realFrameId && typeof r.frameId === 'string' && r.frameId === realFrameId) {
        return { ...r, frameId: tabId };
      }
      return result;
    }
    return result;
  }

  // info 递归改写 frameTree：主 frame id 与子 frame 的 parentId 统一替换为 tabId（子 frame 自身 id 保留）
  private _rewriteFrameTree(node: unknown, tabId: string, realFrameId: string): void {
    if (!node || typeof node !== 'object') {
      return;
    }
    const n = node as { frame?: { id?: string; parentId?: string }; childFrames?: unknown[] };
    if (n.frame && n.frame.id === realFrameId) {
      n.frame.id = tabId;
    }
    if (n.frame && typeof n.frame.parentId === 'string' && n.frame.parentId === realFrameId) {
      n.frame.parentId = tabId;
    }
    for (const child of n.childFrames ?? []) {
      this._rewriteFrameTree(child, tabId, realFrameId);
    }
  }

  // info 判断方法是否属于需桥接的页面域事件（仅这些事件参与帧 id 改写并广播）
  private _isPageDomainEvent(method: string): boolean {
    return (
      method.startsWith('Page.') ||
      method.startsWith('Runtime.') ||
      method.startsWith('DOM.') ||
      method.startsWith('Network.') ||
      method.startsWith('CSS.') ||
      method.startsWith('Log.') ||
      method.startsWith('Debugger.') ||
      method.startsWith('Input.') ||
      method.startsWith('Target.attachedToTarget') ||
      method.startsWith('Target.detachedFromTarget') ||
      method.startsWith('Target.targetDestroyed') ||
      method.startsWith('Target.targetInfoChanged') ||
      method.startsWith('Emulation.')
    );
  }

  // info 向组级监听广播一条 CDP 消息（响应/事件）
  private _emit(message: EdgeCdpResponse | EdgeCdpEventMessage): void {
    for (const listener of Array.from(this.onCDPMessageListeners)) {
      listener(message);
    }
  }

  // info 销毁组：摘除全部视图并广播销毁事件
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const debuggerOwner of Array.from(this.debuggerByTab.values())) {
      debuggerOwner.dispose();
    }
    for (const target of Array.from(this.viewTargets.values())) {
      target.dispose();
    }
    this.viewTargets.clear();
    this.debuggerByTab.clear();
    this.sessionTargets.clear();
    this.syntheticSessionByTab.clear();
    this.mainFrameIdByTab.clear();
    this.pendingViewAdditions.clear();
    this.knownContextIds.clear();
    this.ownedContextIds.clear();
    for (const listener of Array.from(this.onDidDestroyListeners)) {
      listener();
    }
    this.onDidDestroyListeners.clear();
    this.onCDPMessageListeners.clear();
  }
}