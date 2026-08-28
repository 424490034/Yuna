// info edgeViewInspector：跨 frame 元素检查编排（对齐 VS Code browserViewInspector 职责，零旧代码）
// info 定位：监听 CDP 会话的执行上下文事件，探测 preload token 建立「frame ↔ 检查器」的双向绑定；
// info 自动发现 iframe（OOPIF）子树目标并为其附加专属会话；对外提供元素定位/提取解析器，
// info 供 elementContext 跨 frame 调度与拾取复用。单 frame 的 DOM/CSS 检查下沉到 edgeViewFrameInspector。

import {
  EdgeIElementData,
  EdgeCDPTargetInfo,
} from './types';
import {
  EdgeDebugSessionLike,
} from './edgeViewDebugger';
import {
  EdgeFrameInspectorDeps,
  EdgeNodeTarget,
  EdgeViewFrameInspector,
} from './edgeViewFrameInspector';

// info 会话所辖 frame 的字段（最小投影）
interface EdgeExecutionContextInfo {
  readonly uniqueId?: string;
  readonly auxData?: { isDefault?: boolean; frameId?: string };
}

// info 一串已解析的元素：绑定了其所属检查器，可延后提取节点数据
export interface EdgeResolvedElement {
  readonly target: EdgeNodeTarget;
  // info 在被解析的同一 frame 语义内提取节点数据
  extract(): Promise<EdgeIElementData>;
}

// info 元素定位解析器（elementContext 依赖的查询入口）
export interface EdgeElementResolverLike {
  // info 在视图内按选择器定位元素（优先主 frame，遍历各 frame 直至命中）
  resolveElement(viewId: string, selector: string): Promise<EdgeResolvedElement | undefined>;
}

// info 编排所需的最小 debugger 面
export interface EdgeInspectorDebuggerLike {
  // info 附加主调试会话（失败或已销毁返回 undefined）
  attachMainSession(): Promise<EdgeDebugSessionLike | undefined>;
  // info 目标发现事件（iframe/worker 子树）
  onTargetDiscovered(listener: (info: EdgeCDPTargetInfo) => void): void;
  // info 附加到指定子目标并返回其会话
  attachToTarget(targetId: string): Promise<EdgeDebugSessionLike>;
}

// info 会话 ↔ 检查器适配：把 EdgeDebugSessionLike 适配为 EdgeFrameInspectorDeps
function sessionToFrameInspectorDeps(session: EdgeDebugSessionLike): EdgeFrameInspectorDeps {
  return {
    sendCommand: (method, params) => session.sendCommand(method, params),
    onEvent: (listener) => session.onEvent((event) => listener(event.method, event.params)),
  };
}

// info 跨 frame 检查编排器：发现/绑定各 frame 并对外提供元素解析
export class EdgeViewInspector implements EdgeElementResolverLike {
  private readonly registry = new FrameInspectorRegistry();
  // info 页面根会话句柄（sessionId 为空串，供视觉视口缩放等页面域 CDP 查询）
  private mainSession: EdgeDebugSessionLike | undefined;
  private disposed = false;

  constructor(private readonly debuggerOwner: EdgeInspectorDebuggerLike) {
    // info OOPIF（跨源 iframe）目标附加专属会话并接入监听
    this.debuggerOwner.onTargetDiscovered(({ targetId, type }) => {
      if (type !== 'iframe') {
        return;
      }
      void this.debuggerOwner
        .attachToTarget(targetId)
        .then((session) => this.watchSession(session))
        .catch(() => {
          /* 目标可能已销毁 */
        });
    });
    // info 附加主会话并监听执行上下文
    void this.debuggerOwner
      .attachMainSession()
      .then((session) => {
        if (session) {
          this.mainSession = session;
          this.watchSession(session);
        }
      })
      .catch(() => {
        /* 附加失败预期 */
      });
  }

  // info 获取页面视觉视口缩放（对齐 VS Code：Page.getLayoutMetrics → cssVisualViewport.scale）
  // info @returns 缩放系数（页面加载中/查询失败回退 1）
  async getVisualViewportScale(): Promise<number> {
    if (!this.mainSession) {
      return 1;
    }
    try {
      const { result } = (await this.mainSession.sendCommand('Page.getLayoutMetrics')) as {
        result?: { cssVisualViewport?: { scale?: unknown } };
      };
      const scale = result?.cssVisualViewport?.scale;
      if (typeof scale === 'number' && Number.isFinite(scale) && scale > 0) {
        return scale;
      }
    } catch {
      // info 页面加载中忽略，使用默认 1
    }
    return 1;
  }

  // info 监听单个会话：解析执行上下文 → 探测 token → 绑定；frameDetached/上下文清除 → 清理
  private watchSession(session: EdgeDebugSessionLike): void {
    session.onEvent((event) => {
      if (event.method === 'Runtime.executionContextCreated') {
        this.handleContextCreated(session, event.params as EdgeExecutionContextInfo);
        return;
      }
      if (event.method === 'Page.frameDetached') {
        const frameId = (event.params as { frameId?: string } | undefined)?.frameId;
        if (frameId) {
          this.registry.disposeByFrameId(frameId);
        }
        return;
      }
      if (event.method === 'Runtime.executionContextsCleared') {
        // info 导航清空全部上下文：清理本会话持有的检查器
        this.registry.disposeBySession(session);
      }
    });
    session.onClose(() => this.registry.disposeBySession(session));
    // info 开启域以接收上下文与 frame 生命周期事件
    void session.sendCommand('Runtime.enable').catch(() => {
      /* 忽略 */
    });
    void session.sendCommand('Page.enable').catch(() => {
      /* 忽略 */
    });
  }

  // info 处理默认执行上下文创建：探测 preload token 并交给注册表绑定
  private handleContextCreated(session: EdgeDebugSessionLike, info: EdgeExecutionContextInfo): void {
    const context = info?.auxData;
    if (!context?.isDefault || !context.frameId) {
      return;
    }
    const frameId = context.frameId;
    const uniqueContextId = info.uniqueId ?? '';
    // info 监听事件是异步回调，需 catch 防止未处理驳回
    void this.probeFrameToken(session, uniqueContextId)
      .then((token) => {
        if (!token) {
          return;
        }
        this.registry.notifyContextDiscovered(session, uniqueContextId, frameId, token);
      })
      .catch(() => {
        /* 上下文可能在探测间隙被销毁 */
      });
  }

  // info 在指定执行上下文内探测 window.__edgePreload.token
  private async probeFrameToken(session: EdgeDebugSessionLike, uniqueContextId: string): Promise<string | undefined> {
    const expression = 'window.__edgePreload && window.__edgePreload.token';
    const { result } = (await session.sendCommand('Runtime.evaluate', {
      expression,
      returnByValue: true,
      uniqueContextId,
    })) as { result?: { value?: string | undefined } };
    const token = result?.value;
    return typeof token === 'string' && token.length > 0 ? token : undefined;
  }

  // info 渲染进程上报 frame 就绪后经由桥调用，登记 token（与 CDP 上下文对侧匹配）
  reportFrameToken(frameId: string, token: string): void {
    this.registry.notifyFrameReady(frameId, token);
  }

  // info 在视图内定位元素：遍历已知 frame 检查器，返回首个命中（含延迟提取）
  async resolveElement(viewId: string, selector: string): Promise<EdgeResolvedElement | undefined> {
    void viewId;
    for (const frameId of this.registry.frameIds()) {
      if (this.disposed) {
        return undefined;
      }
      const inspector = this.registry.getByFrameId(frameId);
      if (!inspector) {
        continue;
      }
      try {
        const target = await inspector.findSelector(selector);
        if (target) {
          return {
            target,
            extract: () => inspector.extractNodeData(target),
          };
        }
      } catch {
        // info 单个 frame 查询失败不阻断其它 frame
      }
    }
    return undefined;
  }

  // info 释放全部检查器与监听
  dispose(): void {
    this.disposed = true;
    this.registry.dispose();
  }
}

// info 单帧注册项：检查器 + 所属会话
interface FrameInspectorEntry {
  readonly inspector: EdgeViewFrameInspector;
  readonly session: EdgeDebugSessionLike;
}

// info frame 待绑定状态：一端已到达，等待对侧（preload token ↔ CDP 上下文）
// info 当前 CDP 探测路径已直接绑定（见 notifyContextDiscovered），本表为 preload IPC
// info 侧接线（edge:preload:* 通道）预留——notifyFrameReady 匹配 CDP 先到场景时使用
interface PendingSession {
  readonly session: EdgeDebugSessionLike;
  readonly uniqueContextId: string;
  readonly frameId: string;
}

// info 检查器注册表：双向关联 preload token 与 CDP 上下文，按 frameId/session 索引
export class FrameInspectorRegistry {
  private readonly pendingFrames = new Map<string, string>(); // token → frameId
  private readonly pendingSessions = new Map<string, PendingSession>(); // token → 上下文
  private readonly entries = new Map<string, FrameInspectorEntry>(); // frameId → 条目
  private readonly bySession = new Map<EdgeDebugSessionLike, Set<string>>(); // session → frameId 集

  // info 当前已知 frameId 列表
  frameIds(): string[] {
    return Array.from(this.entries.keys());
  }

  // info 按 frameId 取检查器
  getByFrameId(frameId: string): EdgeViewFrameInspector | undefined {
    return this.entries.get(frameId)?.inspector;
  }

  // info preload 侧就绪：若对侧 CDP 上下文已到则立即绑定，否则缓存在待绑定帧表
  notifyFrameReady(frameId: string, token: string): void {
    const pending = this.pendingSessions.get(token);
    if (pending) {
      this.pendingSessions.delete(token);
      this.adopt(pending.session, pending.uniqueContextId, pending.frameId, frameId);
    } else {
      this.pendingFrames.set(token, frameId);
    }
  }

  // info CDP 上下文侧发现：若对侧 preload 帧已到则用其 frameId 绑定，否则直接用 CDP frameId 绑定
  // info fix：此前无 pendingFrames 匹配时悬挂等待 preload IPC 侧 notifyFrameReady，
  // info 但主进程未接线 edge:preload:* 通道，notifyFrameReady 永不触发 → 检查器永不建立，
  // info 元素上下文功能整体失效。CDP 探测路径已持有 token + frameId（经组桥层改写为 tabId），自洽直接绑定。
  notifyContextDiscovered(
    session: EdgeDebugSessionLike,
    uniqueContextId: string,
    frameId: string,
    token: string,
  ): void {
    const candidateFrameId = this.pendingFrames.get(token);
    if (candidateFrameId) {
      this.pendingFrames.delete(token);
      // info 使用 preload 上报的 frameId 保证一致
      this.adopt(session, uniqueContextId, frameId, candidateFrameId);
      return;
    }
    this.adopt(session, uniqueContextId, frameId, frameId);
  }

  // info 绑定：建立检查器并登记到 frameId/session 索引
  private adopt(
    session: EdgeDebugSessionLike,
    uniqueContextId: string,
    frameId: string,
    canonicalFrameId: string,
  ): void {
    void uniqueContextId;
    if (this.entries.has(canonicalFrameId)) {
      return;
    }
    const inspector = new EdgeViewFrameInspector(sessionToFrameInspectorDeps(session));
    this.entries.set(canonicalFrameId, { inspector, session });
    let set = this.bySession.get(session);
    if (!set) {
      set = new Set();
      this.bySession.set(session, set);
    }
    set.add(canonicalFrameId);
    // info 导航清空前也保持原 frameId 索引可用（frameDetached 销毁原条目）
    if (canonicalFrameId !== frameId) {
      this.entries.set(frameId, { inspector, session });
      set.add(frameId);
    }
  }

  // info 按 frameId 清理（frameDetached 触发）
  disposeByFrameId(frameId: string): void {
    const entry = this.entries.get(frameId);
    if (entry) {
      this.removeEntry(entry, frameId);
      entry.inspector.dispose();
    }
    // info 清理待绑定上下文中指向该 frame 的悬挂项
    for (const [token, pending] of this.pendingSessions) {
      if (pending.frameId === frameId) {
        this.pendingSessions.delete(token);
      }
    }
  }

  // info 按会话清理（执行上下文清除 / 会话关闭触发）
  disposeBySession(session: EdgeDebugSessionLike): void {
    const set = this.bySession.get(session);
    if (set) {
      for (const frameId of Array.from(set)) {
        const entry = this.entries.get(frameId);
        if (entry) {
          this.removeEntry(entry, frameId);
          entry.inspector.dispose();
        }
      }
    }
    for (const [token, pending] of this.pendingSessions) {
      if (pending.session === session) {
        this.pendingSessions.delete(token);
      }
    }
  }

  // info 从索引移除条目（反向 bySession 索引同步）
  private removeEntry(entry: FrameInspectorEntry, frameId: string): void {
    this.entries.delete(frameId);
    const set = this.bySession.get(entry.session);
    if (set) {
      set.delete(frameId);
      if (set.size === 0) {
        this.bySession.delete(entry.session);
      }
    }
  }

  // info 释放全部
  dispose(): void {
    for (const entry of this.entries.values()) {
      entry.inspector.dispose();
    }
    this.entries.clear();
    this.bySession.clear();
    this.pendingFrames.clear();
    this.pendingSessions.clear();
  }
}