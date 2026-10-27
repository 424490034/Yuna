// info 定位：负责一次 webContents.debugger 连接的生命周期管理、命令拦截器链、CDP 消息路由、
// info 子 target 发现（Target.setAutoAttach/setDiscoverTargets）与会话注册表。
// info 目标级抽象（sub-target 句柄）由 edgeViewCDPTarget 包装本类，本类仅持有扁平会话注册表与事件。

import {
  isEdgeCdpRequest,
  EDGE_CDP_MESSAGE_INVALID,
  EdgeCdpRequest,
  EdgeCdpEventMessage,
  EdgeCDPTargetInfo,
} from './types';

// ---------------------------------------------------------------------------
// info 底层 debugger 传输层抽象（便于注入伪 transport 做纯逻辑单测）
// ---------------------------------------------------------------------------

// info 抽象 Electron webContents.debugger 的最小接口面，测试与真实环境同构注入
export interface EdgeDebuggerTransport {
  // info 是否已附加
  isAttached(): boolean;
  // info 附加到 webContents（Electron 使用 '1.3' 协议版本）
  attach(protocolVersion: string): void;
  // info 分离
  detach(): void;
  // info 发送一条 CDP 命令
  sendCommand(method: string, params?: unknown, sessionId?: string): Promise<unknown>;
  // info 注册底层消息回流监听（method/params/sessionId）
  onMessage(listener: (method: string, params: unknown, sessionId?: string) => void): void;
  // info 移除底层消息回流监听
  offMessage(listener: (method: string, params: unknown, sessionId?: string) => void): void;
  // info 注册外部 detach 监听（连接被第三方断开时回调 reason）
  onDetach(listener: (reason: string) => void): void;
  // info 移除外部 detach 监听
  offDetach(listener: (reason: string) => void): void;
}

// info 命令拦截器：返回 undefined 放行透传；返回 Promise 则短路，其解析值作为命令响应
export type EdgeCommandInterceptor = (
  method: string,
  params: unknown,
  sessionId?: string,
) => Promise<unknown> | undefined;

// info 会话事件监听
type EdgeSessionEventListener = (event: EdgeCdpEventMessage) => void;
type EdgeGenericListener = () => void;

// info 会话创建时携带的信息
export interface EdgeSessionCreatedInfo {
  readonly session: EdgeDebugSessionLike;
  readonly waitingForDebugger: boolean;
}

// info 根消息监听签名（无 sessionId 的根会话消息，Electron 根 session 即页面 session）
type EdgeRootMessageListener = (method: string, params: unknown) => void;

// info 会话公有契约（edgeViewCDPTarget 依赖本接口建立子目标句柄）
export interface EdgeDebugSessionLike {
  readonly sessionId: string;
  readonly targetId: string;
  readonly parentSessionId?: string;
  onEvent(listener: EdgeSessionEventListener): void;
  onClose(listener: EdgeGenericListener): void;
  sendCommand(method: string, params?: unknown): Promise<unknown>;
  dispose(): void;
}

// info CDP 会话：纯转发/事件派发，命令委托回根 debugger
class EdgeDebugSession implements EdgeDebugSessionLike {
  private readonly eventListeners = new Set<EdgeSessionEventListener>();
  private readonly closeListeners = new Set<EdgeGenericListener>();
  private disposed = false;

  constructor(
    readonly sessionId: string,
    readonly targetId: string,
    readonly parentSessionId: string | undefined,
    private readonly owner: EdgeViewDebugger,
  ) {}

  onEvent(listener: EdgeSessionEventListener): void {
    this.eventListeners.add(listener);
  }

  onClose(listener: EdgeGenericListener): void {
    this.closeListeners.add(listener);
  }

  // info 收到目标事件时由 owner 调用
  emitEvent(event: EdgeCdpEventMessage): void {
    for (const listener of Array.from(this.eventListeners)) {
      listener(event);
    }
  }

  async sendCommand(method: string, params?: unknown): Promise<unknown> {
    return this.owner.sendCommand(method, params, this.sessionId);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const listener of Array.from(this.closeListeners)) {
      listener();
    }
    this.eventListeners.clear();
    this.closeListeners.clear();
  }
}

// ---------------------------------------------------------------------------
// info EdgeViewDebugger 主体
// ---------------------------------------------------------------------------

// info 一条 debugger 连接的管理者：拦截器链 + 命令透传 + 消息路由 + 子 target 发现
export class EdgeViewDebugger {
  private readonly transport: EdgeDebuggerTransport;
  private readonly interceptors = new Set<EdgeCommandInterceptor>();
  private readonly sessions = new Map<string, EdgeDebugSession>();
  private readonly _knownTargets = new Map<string, EdgeCDPTargetInfo>();
  // info 页面根会话：代表页面自身（sessionId 为空串），供检查器监听页面域事件
  private mainSession: EdgeDebugSession | undefined;

  private readonly sessionCreatedListeners = new Set<(info: EdgeSessionCreatedInfo) => void>();
  private readonly rootMessageListeners = new Set<EdgeRootMessageListener>();
  private readonly targetDiscoveredListeners = new Set<(info: EdgeCDPTargetInfo) => void>();
  private readonly targetDestroyedListeners = new Set<(targetId: string) => void>();
  private readonly targetInfoChangedListeners = new Set<(info: EdgeCDPTargetInfo) => void>();
  private readonly disposeListeners = new Set<() => void>();

  private readonly messageHandler: (method: string, params: unknown, sessionId?: string) => void;
  // info 外部 detach 事件桥接（transport 层回调 → 级联失效处理）
  private readonly detachHandler: (reason: string) => void;
  private disposed = false;

  constructor(transport: EdgeDebuggerTransport) {
    this.transport = transport;
    this.messageHandler = (method, params, sessionId) => this.routeCDPMessage(method, params, sessionId);
    // info 外部 detach（DevTools 接管/目标关闭）：会话表即刻失效并清空已知目标，等待下次附加重新发现
    this.detachHandler = () => this.handleDebuggerDetached();
    this.transport.onDetach(this.detachHandler);
  }

  // info 已知目标表：已发现 targetId → 目标信息
  get knownTargets(): ReadonlyMap<string, EdgeCDPTargetInfo> {
    return this._knownTargets;
  }

  // info 目标发现事件
  onTargetDiscovered(listener: (info: EdgeCDPTargetInfo) => void): void {
    this.targetDiscoveredListeners.add(listener);
  }

  // info 目标销毁事件
  onTargetDestroyed(listener: (targetId: string) => void): void {
    this.targetDestroyedListeners.add(listener);
  }

  // info 目标信息变更事件
  onTargetInfoChanged(listener: (info: EdgeCDPTargetInfo) => void): void {
    this.targetInfoChangedListeners.add(listener);
  }

  // info 会话创建事件
  onSessionCreated(listener: (info: EdgeSessionCreatedInfo) => void): void {
    this.sessionCreatedListeners.add(listener);
  }

  // info 根消息事件（无 sessionId 的页面域消息，由组桥接层转发为合成会话事件）
  onRootMessage(listener: EdgeRootMessageListener): void {
    this.rootMessageListeners.add(listener);
  }

  // info 销毁通知：组/上层在 debugger 被释放时同步清理其挂接的资源（emulator/inspector）
  // info @param listener 销毁回调
  // info @returns 解除注册函数
  onDispose(listener: () => void): () => void {
    this.disposeListeners.add(listener);
    return () => this.disposeListeners.delete(listener);
  }

  // info 附加到 webContents 并配置自动附加与目标发现
  async attach(): Promise<void> {
    this.ensureAttached();
  }

  // info 附加主调试会话并返回页面根会话（供检查器监听页面域事件）
  // info @returns 页面根会话（已销毁或附加失败返回 undefined）
  async attachMainSession(): Promise<EdgeDebugSessionLike | undefined> {
    if (this.disposed) {
      return undefined;
    }
    if (this.mainSession) {
      return this.mainSession;
    }
    try {
      this.ensureAttached();
    } catch {
      return undefined;
    }
    // info 根会话代表页面自身：sessionId 为空串（匹配无 sessionId 的根消息）
    this.mainSession = new EdgeDebugSession('', 'main', undefined, this);
    return this.mainSession;
  }

  // info 附加到指定子目标，返回其会话（Electron 中的 Target.attachToTarget 由组代理合成会话）
  async attachToTarget(targetId: string): Promise<EdgeDebugSessionLike> {
    this.ensureAttached();
    const result = (await this.transport.sendCommand('Target.attachToTarget', {
      targetId,
      flatten: true,
    })) as { sessionId?: string };
    const session = result?.sessionId ? this.sessions.get(result.sessionId) : undefined;
    if (!session) {
      throw new Error(`Failed to attach to target ${targetId}`);
    }
    return session;
  }

  // info 注册命令拦截器，返回解除注册函数
  registerCommandInterceptor(interceptor: EdgeCommandInterceptor): () => void {
    this.interceptors.add(interceptor);
    return () => this.interceptors.delete(interceptor);
  }

  // info 发送结构化 CDP 请求：先做消息校验，再进拦截器链与透传
  async sendRequest(message: EdgeCdpRequest): Promise<unknown> {
    if (!isEdgeCdpRequest(message)) {
      throw new Error(EDGE_CDP_MESSAGE_INVALID);
    }
    return this.sendCommand(message.method, message.params, message.sessionId);
  }

  // info 发送 CDP 命令：先过拦截器链（短路返回），再透传至底层 debugger
  async sendCommand(method: string, params?: unknown, sessionId?: string): Promise<unknown> {
    this.ensureAttached();
    for (const interceptor of this.interceptors) {
      const result = interceptor(method, params, sessionId);
      if (result !== undefined) {
        return result;
      }
    }
    return this.transport.sendCommand(method, params, sessionId);
  }

  // info 绕过拦截器链直发（受信内部调用方自身实现拦截器时避免重入）
  async sendCommandRaw(method: string, params?: unknown, sessionId?: string): Promise<unknown> {
    this.ensureAttached();
    return this.transport.sendCommand(method, params, sessionId);
  }

  // info 分离并清理
  detach(): void {
    this.dispose();
  }

  // info 确保已附加：未附加则监听消息回流、attach、并发配置自动附加与目标发现
  private ensureAttached(): void {
    if (this.disposed) {
      throw new Error('Edge view debugger is disposed');
    }
    if (this.transport.isAttached()) {
      return;
    }
    this.transport.onMessage(this.messageHandler);
    this.transport.attach('1.3');
    // 自动附加子 target 以发现 OOPIF/worker（detach 取消挂起命令的拒绝属预期）
    void this.transport
      .sendCommand('Target.setAutoAttach', {
        autoAttach: true,
        flatten: true,
        waitForDebuggerOnStart: false,
      })
      .catch(() => {
        /* 预期：detach 取消挂起命令时的拒绝 */
      });
    // 仍开启 discoverTargets 以获取目标信息变更
    void this.transport
      .sendCommand('Target.setDiscoverTargets', {
        discover: true,
      })
      .catch(() => {
        /* 预期 */
      });
  }

  // info 外部 detach 级联失效：会话全部关闭（等价逐会话 detachedFromTarget）、
  // info 已知目标表清空（重连后 setAutoAttach 重新发现，检查器据此重绑子目标会话）
  private handleDebuggerDetached(): void {
    if (this.disposed) {
      return;
    }
    for (const sessionId of Array.from(this.sessions.keys())) {
      this.closeSession(sessionId);
    }
    this._knownTargets.clear();
  }

  // info 路由底层回流消息：识别目标/会话生命周期事件，并将普通事件转发至对应会话
  private routeCDPMessage(method: string, params: unknown, sessionId?: string): void {
    if (method === 'Target.attachedToTarget') {
      const p = params as { sessionId: string; targetInfo: EdgeCDPTargetInfo; waitingForDebugger: boolean };
      this.registerSession(p.sessionId, p.targetInfo, p.waitingForDebugger, sessionId);
    } else if (method === 'Target.detachedFromTarget') {
      const p = params as { sessionId: string };
      this.closeSession(p.sessionId);
    } else if (method === 'Target.targetDestroyed') {
      const p = params as { targetId: string };
      this.destroyTarget(p.targetId);
    } else if (method === 'Target.targetInfoChanged') {
      const p = params as { targetInfo: EdgeCDPTargetInfo };
      if (this._knownTargets.get(p.targetInfo.targetId) !== undefined) {
        this._knownTargets.set(p.targetInfo.targetId, p.targetInfo);
        for (const listener of Array.from(this.targetInfoChangedListeners)) {
          listener(p.targetInfo);
        }
      }
    }

    // info 无 sessionId 的根消息（Electron 根 session 即页面 session）：
    // info 页面域事件由组桥接层统一改写主 frame id 后广播，生命周期事件不转发；
    // info 同时分发到主会话供检查器监听执行上下文等页面域事件
    if (!sessionId) {
      for (const listener of Array.from(this.rootMessageListeners)) {
        listener(method, params);
      }
      if (this.mainSession) {
        this.mainSession.emitEvent({ method, params, sessionId: '' });
      }
      return;
    }

    const session = sessionId ? this.sessions.get(sessionId) : undefined;
    if (session) {
      session.emitEvent({ method, params, sessionId });
    }
  }

  // info 注册新会话：首次出现的 targetId 触发目标发现
  private registerSession(
    sessionId: string,
    targetInfo: EdgeCDPTargetInfo,
    waitingForDebugger: boolean,
    parentSessionId?: string,
  ): EdgeDebugSession {
    if (this._knownTargets.get(targetInfo.targetId) === undefined) {
      this._knownTargets.set(targetInfo.targetId, targetInfo);
      for (const listener of Array.from(this.targetDiscoveredListeners)) {
        listener(targetInfo);
      }
    }

    const existing = this.sessions.get(sessionId);
    if (existing) {
      return existing;
    }

    const session = new EdgeDebugSession(sessionId, targetInfo.targetId, parentSessionId, this);
    this.sessions.set(sessionId, session);
    session.onClose(() => {
      this.sessions.delete(sessionId);
    });

    for (const listener of Array.from(this.sessionCreatedListeners)) {
      listener({ session, waitingForDebugger });
    }
    return session;
  }

  // info 目标被销毁：先级联销毁该目标的全部会话，再触发销毁事件
  private destroyTarget(targetId: string): void {
    const toDispose: string[] = [];
    for (const [sessionId, session] of this.sessions) {
      if (session.targetId === targetId) {
        toDispose.push(sessionId);
      }
    }
    for (const sessionId of toDispose) {
      this.closeSession(sessionId);
    }
    if (this._knownTargets.delete(targetId)) {
      for (const listener of Array.from(this.targetDestroyedListeners)) {
        listener(targetId);
      }
    }
  }

  private closeSession(sessionId: string): void {
    this.sessions.get(sessionId)?.dispose();
  }

  // info 销毁：分离底层连接并清空内部状态
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.transport.offDetach(this.detachHandler);
    this.mainSession?.dispose();
    this.mainSession = undefined;
    this.transport.detach();
    this.sessionCreatedListeners.clear();
    this.rootMessageListeners.clear();
    this.targetDiscoveredListeners.clear();
    this.targetDestroyedListeners.clear();
    this.targetInfoChangedListeners.clear();
    this.interceptors.clear();
    this.sessions.clear();
    this._knownTargets.clear();
    for (const listener of Array.from(this.disposeListeners)) {
      listener();
    }
    this.disposeListeners.clear();
  }
}