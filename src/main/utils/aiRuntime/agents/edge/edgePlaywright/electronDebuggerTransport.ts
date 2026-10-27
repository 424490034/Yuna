// info electronDebuggerTransport：Electron webContents.debugger 真实传输层（零旧代码）
// info 定位：把 Electron 的 WebContents.debugger API 适配为 EdgeDebuggerTransport 契约，
// info 供 edgeViewDebugger 使用。消息回流（method/params/sessionId）由 message 事件转发给已注册监听。
// info 注意：Electron 要求 attach 前必须存在至少一个 message 监听，否则抛错，故 attach 前强制校验。

import type { WebContents } from 'electron';
import { winNotification } from '../../../../ElectronNotification';
import {
  EDGE_CDP_ATTACH_CONFLICT,
  EDGE_CDP_ATTACH_CONFLICT_MESSAGE,
} from './types';
import { EdgeDebuggerTransport } from './edgeViewDebugger';

// info 底层回流消息监听签名（采用 Electron debugger message 事件：method/params/sessionId）
type TransportMessageListener = (method: string, params: unknown, sessionId?: string) => void;

// info 外部 detach 监听签名（reason 为 Electron 给出的分离原因）
type TransportDetachListener = (reason: string) => void;

// info 基于 Electron WebContents.debugger 的真实传输实现
export class ElectronEdgeDebuggerTransport implements EdgeDebuggerTransport {
  private readonly listeners = new Set<TransportMessageListener>();
  // info 外部 detach 监听表（DevTools 接管/目标关闭等第三方断开场景）
  private readonly detachListeners = new Set<TransportDetachListener>();
  // info F4: 附加冲突用户提示限频（避免重试期间反复弹通知）
  private lastConflictNotifyAt = 0;
  // info 桥接 Electron message 事件 → 转发给全部监听（sessionId 由底层透传）
  private readonly onDebuggerMessage = (
    _event: Electron.Event,
    method: string,
    params: unknown,
    sessionId?: string,
  ): void => {
    for (const listener of Array.from(this.listeners)) {
      listener(method, params, sessionId);
    }
  };
  // info 桥接 Electron detach 事件 → 转发给全部外部 detach 监听
  private readonly onDebuggerDetach = (_event: Electron.Event, reason: string): void => {
    for (const listener of Array.from(this.detachListeners)) {
      listener(reason);
    }
  };

  constructor(private readonly webContents: WebContents) {
    // info 外部 detach 在 debugger 存续期间随时可发生，构造即监听（主动 detach 时注销）
    if (!webContents.isDestroyed()) {
      webContents.debugger.on('detach', this.onDebuggerDetach);
    }
  }

  // info 是否已附加：webContents 销毁或未附加时返回 false
  isAttached(): boolean {
    if (this.webContents.isDestroyed()) {
      return false;
    }
    try {
      return this.webContents.debugger.isAttached();
    } catch {
      return false;
    }
  }

  // info F4: 附加冲突检测与用户提示——DevTools 等占用调试器时不得强制 detach 让渡，
  // info 否则会断开用户正在使用的开发者工具；改为抛出明确错误 + 用户可感知提示
  private throwAttachConflict(reason: string): never {
    if (Date.now() - this.lastConflictNotifyAt > 10_000) {
      this.lastConflictNotifyAt = Date.now();
      winNotification({
        title: '浏览器 AI 助手',
        body: EDGE_CDP_ATTACH_CONFLICT_MESSAGE,
      });
    }
    throw new Error(`${EDGE_CDP_ATTACH_CONFLICT}: ${EDGE_CDP_ATTACH_CONFLICT_MESSAGE}（${reason}）`);
  }

  // info 附加到 webContents（Electron 使用 '1.3' 协议版本）
  attach(protocolVersion: string): void {
    if (this.webContents.isDestroyed()) {
      throw new Error('Cannot attach debugger: webContents is destroyed');
    }
    if (this.listeners.size === 0) {
      throw new Error('Cannot attach debugger: register an onMessage listener first');
    }
    // info F4: 附加时已被占用（DevTools 或其他实例持有）→ 冲突，不强制 detach 他人
    if (this.isAttached()) {
      this.throwAttachConflict('调试器已被占用');
    }
    this.webContents.debugger.on('message', this.onDebuggerMessage);
    try {
      this.webContents.debugger.attach(protocolVersion);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // info Electron 对重复附加抛出 "Another debugger is already attached" 之类错误
      if (/debugger.*already|already.*attached|占用/i.test(msg)) {
        this.throwAttachConflict(msg);
      }
      throw err;
    }
  }

  // info 分离并移除消息回流与 detach 监听
  detach(): void {
    this.webContents.debugger.removeListener('message', this.onDebuggerMessage);
    this.webContents.debugger.removeListener('detach', this.onDebuggerDetach);
    if (this.webContents.isDestroyed()) {
      return;
    }
    try {
      if (this.webContents.debugger.isAttached()) {
        this.webContents.debugger.detach();
      }
    } catch {
      /* 分离失败可忽略（webContents 已被回收） */
    }
  }

  // info 发送一条 CDP 命令；底层错误对象的 error 字段转为异常向上抛出
  async sendCommand(method: string, params?: unknown, sessionId?: string): Promise<unknown> {
    if (this.webContents.isDestroyed()) {
      throw new Error('Cannot send CDP command: webContents is destroyed');
    }
    const result = await this.webContents.debugger.sendCommand(
      method,
      params as Record<string, unknown> | undefined,
      sessionId,
    );
    if (result && typeof result === 'object' && 'error' in result) {
      const errObj = (result as { error?: { code?: number; message?: string } }).error;
      throw new Error(errObj?.message ?? `CDP command failed: ${method}`);
    }
    return result;
  }

  // info 注册回流消息监听
  onMessage(listener: TransportMessageListener): void {
    this.listeners.add(listener);
  }

  // info 移除回流消息监听
  offMessage(listener: TransportMessageListener): void {
    this.listeners.delete(listener);
  }

  // info 注册外部 detach 监听（底层连接被第三方断开时回调 reason）
  onDetach(listener: TransportDetachListener): void {
    this.detachListeners.add(listener);
  }

  // info 移除外部 detach 监听
  offDetach(listener: TransportDetachListener): void {
    this.detachListeners.delete(listener);
  }
}