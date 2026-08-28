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
  // info 主 frame 当前 loader id 表：JS 导航时据此合成 commit/DOMContentLoaded/load 生命周期事件
  private readonly mainLoaderIdByTab = new Map<string, string>();
  // info 主 frame 已创建执行上下文表：JS 导航时据此合成旧上下文销毁事件
  private readonly mainContextIdsByTab = new Map<string, Set<number>>();
  private readonly knownContextIds = new Set<string>();
  private readonly ownedContextIds = new Set<string>();
  // info 自增上下文序号：销毁后不复用序号，避免 id 冲突（基于 size+1 在销毁后可能重复）
  private contextSeq = 0;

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
    const views = this.deps.registry.getAllViews();
    // info E2E 诊断：启动对账时各视图的 audience 快照（确认过滤命中）
    for (const v of views) {
      aiLogger.info(
        `[EdgeViewGroup][activate] id=${this.id} view=${v.tabId} audiences=${JSON.stringify(v.audiences)} matched=${matchesEdgeViewGroupFilter(v.tabId, v.audiences, this.filter)}`,
      );
    }
    await Promise.all(
      views.map((view) => this._reconcileView(view)),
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

    // info 目标关闭即摘除（摘除过程会向 CDP 客户端广播销毁事件，幂等安全）
    target.onClose(() => {
      this._detachTarget(tabId);
    });

    // info 对齐真实 CDP：目标加入后广播 attachedToTarget，让已连接的 CDP 客户端（Playwright）
    // info 感知新目标并建立 Page。连接建立前广播会被 transport 丢弃（无监听），连接后
    // info 重建的视图（webview 重挂载/同 tabId 重建）依赖此事件恢复 Page↔viewId 映射。
    this._emit({
      method: 'Target.attachedToTarget',
      params: {
        sessionId: syntheticSessionId,
        waitingForDebugger: false,
        targetInfo: this._buildPlaywrightTargetInfo(target),
      },
    });
  }

  // info 从组内摘除目标并向 CDP 客户端广播销毁事件（幂等；对齐真实 CDP 的 detached/destroyed）
  // info 不广播的后果：Playwright 的 Page 对象不知目标已死，沦为僵尸（url 缓存/命令报
  // info "webContents is destroyed"），会话侧 viewIdToPage 映射永不失效。
  private _detachTarget(tabId: string): void {
    const target = this.viewTargets.get(tabId);
    if (!target) {
      return;
    }
    this.viewTargets.delete(tabId);
    this.debuggerByTab.delete(tabId);
    const syntheticSessionId = this.syntheticSessionByTab.get(tabId);
    if (syntheticSessionId) {
      this.sessionTargets.delete(syntheticSessionId);
      this.syntheticSessionByTab.delete(tabId);
      // info 先解绑会话再销毁目标：Playwright 收到 detached 后关闭对应 Page 触发 close 事件
      this._emit({ method: 'Target.detachedFromTarget', params: { sessionId: syntheticSessionId } });
    }
    this._emit({ method: 'Target.targetDestroyed', params: { targetId: tabId } });
    target.dispose();
  }

  // info 从组移除视图（不销毁视图本身，仅解绑）
  async removeView(tabId: string): Promise<void> {
    this._detachTarget(tabId);
    // info 无目标但残留的合成会话/帧映射兜底清理
    const syntheticSessionId = this.syntheticSessionByTab.get(tabId);
    if (syntheticSessionId) {
      this.sessionTargets.delete(syntheticSessionId);
      this.syntheticSessionByTab.delete(tabId);
    }
    this.mainFrameIdByTab.delete(tabId);
    this.mainLoaderIdByTab.delete(tabId);
    this.mainContextIdsByTab.delete(tabId);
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

  // info 新建 browser context（记录为组自有 context，序号单调递增防销毁后冲突）
  createBrowserContext(): string {
    this.contextSeq += 1;
    const contextId = `edge-ctx-${this.contextSeq}`;
    this.knownContextIds.add(contextId);
    this.ownedContextIds.add(contextId);
    return contextId;
  }

  // info 销毁组自有的 browser context（同时摘除所属视图）
  // info fix：此前遍历 viewTargets 全部摘除——销毁任一自有 context 会误伤同组其他视图；
  // info 现按视图的 browserContextId 精确过滤，仅销毁属于该 context 的视图（对齐 VS Code 语义）
  async disposeBrowserContext(browserContextId: string): Promise<void> {
    if (!this.ownedContextIds.has(browserContextId)) {
      throw new Error(`Can only dispose browser contexts created by this group`);
    }
    const tabIds = Array.from(this.viewTargets.entries())
      .filter(([, target]) => target.targetInfo.browserContextId === browserContextId)
      .map(([tabId]) => tabId);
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
      if (method === 'Target.setDiscoverTargets') {
        // info Electron 无浏览器级目标发现：静默接受，目标由组按视图协调（对齐 VS Code ensureAttached）
        this._emit({ id: message.id, result: {}, sessionId: message.sessionId });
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
          // info 键盘类输入命令翻译：Electron 的 Input.insertText/dispatchKeyEvent 按窗口键盘焦点
          // info 路由（焦点在渲染层聊天框时事件错落），改为目标视图内 Runtime.evaluate 合成等价输入
          if (await this._translateKeyboardInput(target.edgeViewId, debuggerOwner, method, params)) {
            this._emit({ id: message.id, result: {}, sessionId: message.sessionId });
            return;
          }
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

  // info 键盘类输入命令翻译：Electron 的 webContents.debugger 会把 Input.insertText /
  // info dispatchKeyEvent 交给窗口当前持有键盘焦点的 webContents（E2E 中焦点常在渲染层聊天框），
  // info 且 sendInputEvent 需要宿主窗口持有 OS 级系统焦点，后台运行时事件被静默丢弃。
  // info 此处改为在目标视图主 frame 内 Runtime.evaluate 合成等价 DOM 输入，彻底不依赖焦点路由。
  // info @returns 是否已翻译处理（true 时调用方直接回成功响应）
  private async _translateKeyboardInput(
    tabId: string,
    debuggerOwner: EdgeViewDebugger,
    method: string,
    params: Record<string, unknown>,
  ): Promise<boolean> {
    void tabId;
    if (method !== 'Input.insertText' && method !== 'Input.dispatchKeyEvent') {
      return false;
    }
    // info insertText 语义：向 guest 内当前聚焦元素插入文本，等价 execCommand（产生 input 事件，框架可感知）
    if (method === 'Input.insertText') {
      const text = typeof params.text === 'string' ? params.text : '';
      if (!text) {
        return true;
      }
      await this._evalInView(
        debuggerOwner,
        `document.execCommand('insertText', false, ${JSON.stringify(text)})`,
      );
      return true;
    }
    // info dispatchKeyEvent：按 CDP 事件类型合成对应 DOM KeyboardEvent 派发到当前聚焦元素
    const type = String(params.type ?? '');
    const key = String(params.key ?? params.text ?? '');
    const code = String(params.code ?? '');
    const keyCode = Number(params.windowsVirtualKeyCode ?? params.keyCode ?? 0);
    const modifiers = typeof params.modifiers === 'number' ? params.modifiers : 0;
    const keyJson = JSON.stringify(key);
    const opts = [
      `key: ${keyJson}`,
      `code: ${JSON.stringify(code || key)}`,
      `keyCode: ${keyCode}`,
      `which: ${keyCode}`,
      'bubbles: true',
      'cancelable: true',
      `altKey: ${modifiers & 1 ? 'true' : 'false'}`,
      `ctrlKey: ${modifiers & 2 ? 'true' : 'false'}`,
      `shiftKey: ${modifiers & 4 ? 'true' : 'false'}`,
      `metaKey: ${modifiers & 8 ? 'true' : 'false'}`,
    ].join(', ');
    // info CDP type → DOM 事件名映射（rawKeyDown/keyDown→keydown，char→keypress，keyUp→keyup）
    const domType = type === 'char' ? 'keypress' : type === 'keyUp' ? 'keyup' : 'keydown';
    // info 可打印文本（keyDown 携带 text / char 单字符）：CDP 依赖 Chromium 合成 char，
    // info 此处绕过了 Input 域，需要自行用 execCommand 写入文本产生 input 事件
    const text = typeof params.text === 'string' ? params.text : type === 'char' && key.length === 1 ? key : '';
    const textExpr = text
      ? `document.execCommand('insertText', false, ${JSON.stringify(text)});`
      : '';
    // info Enter 无修饰键时补浏览器默认行为：聚焦元素所属表单隐式提交（页面 preventDefault 时跳过）
    const submitExpr =
      key === 'Enter' && type !== 'keyUp' && !modifiers
        ? `if (!ev.defaultPrevented) { var f = el.closest && el.closest('form'); if (f) { f.requestSubmit(); } }`
        : '';
    const expr = `(function() {
  var el = document.activeElement || document.body;
  var ev = new KeyboardEvent('${domType}', { ${opts} });
  el.dispatchEvent(ev);
  ${textExpr}
  ${submitExpr}
  return true;
})()`;
    await this._evalInView(debuggerOwner, expr);
    return true;
  }

  // info 在目标视图主 frame 执行 JS（经该视图 debugger 的 Runtime.evaluate，不依赖窗口焦点）
  private async _evalInView(debuggerOwner: EdgeViewDebugger, expression: string): Promise<void> {
    await debuggerOwner.sendCommand(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      undefined,
    );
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
  // info 同时补齐 Electron 缺陷：JS 触发导航时 webContents.debugger 不发 Page.lifecycleEvent 与
  // info Runtime.executionContextDestroyed，导致 Playwright 等不到 commit/load、残留已销毁上下文，
  // info 后续动作（如键盘提交）落在失效上下文上被静默丢弃。此处依据真实事件合成缺失协议事件。
  private _rewriteInbound(tabId: string, method: string, params: unknown): unknown {
    if (!this._isPageDomainEvent(method)) {
      return undefined;
    }
    // info 生命周期合成先行（基于原始事件），再走统一改写广播
    this._synthesizeLifecycle(tabId, method, params);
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

  // info 生命周期事件合成：依据 Page.frameNavigated / domContentEventFired / loadEventFired /
  // info Runtime.executionContextCreated 真实事件，补发缺失的 Page.lifecycleEvent 与旧上下文销毁事件。
  // info Chromium 真实顺序：commit → frameNavigated → DOMContentLoaded → load；上下文随 commit 销毁重建。
  private _synthesizeLifecycle(tabId: string, method: string, params: unknown): void {
    const sessionId = this.syntheticSessionByTab.get(tabId);
    if (!sessionId) {
      return;
    }
    const p = (params ?? {}) as {
      frame?: { loaderId?: unknown; timestamp?: unknown };
      timestamp?: unknown;
      context?: { id?: unknown; auxData?: { frameId?: unknown } };
    };
    if (method === 'Page.frameNavigated') {
      const newLoader = typeof p.frame?.loaderId === 'string' ? p.frame.loaderId : '';
      if (newLoader && newLoader !== this.mainLoaderIdByTab.get(tabId)) {
        // info 先发 commit，再销毁旧文档主 frame 上下文（上下文随文档销毁）
        this._emit({
          method: 'Page.lifecycleEvent',
          params: {
            frameId: tabId,
            loaderId: newLoader,
            name: 'commit',
            timestamp: typeof p.frame?.timestamp === 'number' ? p.frame.timestamp : 0,
          },
          sessionId,
        });
        const contexts = this.mainContextIdsByTab.get(tabId);
        if (contexts) {
          for (const cid of contexts) {
            this._emit({
              method: 'Runtime.executionContextDestroyed',
              params: { executionContextId: cid, executionContextUniqueId: '' },
              sessionId,
            });
          }
          contexts.clear();
        }
        this.mainLoaderIdByTab.set(tabId, newLoader);
      }
    } else if (method === 'Page.domContentEventFired' && this.mainLoaderIdByTab.has(tabId)) {
      this._emit({
        method: 'Page.lifecycleEvent',
        params: {
          frameId: tabId,
          loaderId: this.mainLoaderIdByTab.get(tabId) ?? '',
          name: 'DOMContentLoaded',
          timestamp: typeof p.timestamp === 'number' ? p.timestamp : 0,
        },
        sessionId,
      });
    } else if (method === 'Page.loadEventFired' && this.mainLoaderIdByTab.has(tabId)) {
      this._emit({
        method: 'Page.lifecycleEvent',
        params: {
          frameId: tabId,
          loaderId: this.mainLoaderIdByTab.get(tabId) ?? '',
          name: 'load',
          timestamp: typeof p.timestamp === 'number' ? p.timestamp : 0,
        },
        sessionId,
      });
    } else if (
      method === 'Runtime.executionContextCreated' &&
      typeof p.context?.id === 'number' &&
      p.context?.auxData?.frameId === this.mainFrameIdByTab.get(tabId)
    ) {
      // info 记录主 frame 新上下文：下次导航时合成销毁
      let contexts = this.mainContextIdsByTab.get(tabId);
      if (!contexts) {
        contexts = new Set<number>();
        this.mainContextIdsByTab.set(tabId, contexts);
      }
      contexts.add(p.context.id);
    }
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
    this.mainLoaderIdByTab.clear();
    this.mainContextIdsByTab.clear();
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