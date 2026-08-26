// info edgeViewCDPTarget：单个 CDP 子目标（page/iframe/worker）的抽象（对齐 VS Code browserViewCDPTarget）
// info 定位：包装 EdgeViewDebugger 的传输层，跟踪会话并转发目标信息变更；
// info 一个 target 对应一个目标信息 + 若干会话（iframe 可多个会话/嵌套）。
// info 由组机制（edgeViewGroup）动态创建/销毁，负责目标级生命周期与会话级联销毁。

import { EdgeCDPTargetInfo } from './types';
import { EdgeDebugSessionLike } from './edgeViewDebugger';

// info 会话创建事件载荷（requesterSessionId 为发起附加的父会话，可选）
export interface EdgeCDPRSessionCreatedEvent {
  readonly session: EdgeDebugSessionLike;
  readonly waitingForDebugger: boolean;
  readonly requesterSessionId?: string;
}

// info 目标所依赖的 debugger 最小接口（便于测试注入）
export interface EdgeCDPTargetDebuggerLike {
  // info 目标信息变更事件
  onTargetInfoChanged(listener: (info: EdgeCDPTargetInfo) => void): void;
  // info 目标销毁事件
  onTargetDestroyed(listener: (targetId: string) => void): void;
  // info 附加到指定子目标
  attachToTarget(targetId: string): Promise<EdgeDebugSessionLike>;
}

// info 会话创建/关闭监听
type SessionListener = (event: EdgeCDPRSessionCreatedEvent) => void;
type GenericListener = () => void;
type TargetInfoListener = (info: EdgeCDPTargetInfo) => void;

// info 一个 CDP 子目标的句柄：page/iframe/worker 通用
export class EdgeViewCDPTarget {
  protected readonly _sessions = new Map<string, EdgeDebugSessionLike>();
  private readonly sessionCreatedListeners = new Set<SessionListener>();
  private readonly closeListeners = new Set<GenericListener>();
  private readonly targetInfoChangedListeners = new Set<TargetInfoListener>();
  private disposed = false;

  constructor(
    private readonly debuggerOwner: EdgeCDPTargetDebuggerLike,
    private readonly _targetInfo: EdgeCDPTargetInfo,
    readonly edgeViewId: string,
  ) {
    // 目标信息变更仅受理本目标
    this.debuggerOwner.onTargetInfoChanged((info: EdgeCDPTargetInfo) => {
      if (info.targetId !== this._targetInfo.targetId) {
        return;
      }
      if (info.title !== this._targetInfo.title || info.url !== this._targetInfo.url) {
        this._targetInfo.title = info.title;
        this._targetInfo.url = info.url;
        for (const listener of Array.from(this.targetInfoChangedListeners)) {
          listener(this.targetInfo);
        }
      }
    });
    // 目标销毁即级联销毁本句柄
    this.debuggerOwner.onTargetDestroyed((targetId: string) => {
      if (targetId === this._targetInfo.targetId) {
        this.dispose();
      }
    });
  }

  // info 已持有会话（只读副本）
  get sessions(): ReadonlyMap<string, EdgeDebugSessionLike> {
    return this._sessions;
  }

  // info 最新目标信息：附加态随会话数实时反映，并注入本视图 edgeViewId
  get targetInfo(): EdgeCDPTargetInfo {
    return {
      ...this._targetInfo,
      attached: this._sessions.size > 0,
      edgeViewId: this.edgeViewId,
    };
  }

  // info 会话创建事件
  onSessionCreated(listener: SessionListener): void {
    this.sessionCreatedListeners.add(listener);
  }

  // info 目标关闭事件
  onClose(listener: GenericListener): void {
    this.closeListeners.add(listener);
  }

  // info 目标信息变更事件
  onTargetInfoChanged(listener: TargetInfoListener): void {
    this.targetInfoChangedListeners.add(listener);
  }

  // info 附加到子目标并登记会话
  async attach(requesterSessionId?: string): Promise<EdgeDebugSessionLike> {
    const session = await this.debuggerOwner.attachToTarget(this._targetInfo.targetId);
    this.notifySessionCreated(session, false, requesterSessionId);
    return session;
  }

  // info 登记一个已建立会话（可能由 debugger 自动附加事件先发现）
  notifySessionCreated(
    session: EdgeDebugSessionLike,
    waitingForDebugger: boolean,
    requesterSessionId?: string,
  ): void {
    if (this._sessions.has(session.sessionId)) {
      return;
    }
    if (this._sessions.size === 0) {
      // 首个会话建立：目标进入附加态，广播信息变更
      for (const listener of Array.from(this.targetInfoChangedListeners)) {
        listener(this.targetInfo);
      }
    }
    this._sessions.set(session.sessionId, session);
    session.onClose(() => {
      this._sessions.delete(session.sessionId);
      if (this._sessions.size === 0) {
        // 末个会话关闭：目标回到未附加态
        for (const listener of Array.from(this.targetInfoChangedListeners)) {
          listener(this.targetInfo);
        }
      }
    });
    for (const listener of Array.from(this.sessionCreatedListeners)) {
      listener({ session, waitingForDebugger, requesterSessionId });
    }
  }

  // info 销毁：级联销毁本目标持有的全部会话，并广播关闭事件
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const session of Array.from(this._sessions.values())) {
      session.dispose();
    }
    this._sessions.clear();
    for (const listener of Array.from(this.closeListeners)) {
      listener();
    }
    this.sessionCreatedListeners.clear();
    this.closeListeners.clear();
    this.targetInfoChangedListeners.clear();
  }
}