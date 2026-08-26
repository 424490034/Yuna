// info electronDebuggerTransport：Electron webContents.debugger 真实传输层（对齐 VS Code debugTransport，零旧代码）
// info 定位：把 Electron 的 WebContents.debugger API 适配为 EdgeDebuggerTransport 契约，
// info 供 edgeViewDebugger 使用。消息回流（method/params/sessionId）由 message 事件转发给已注册监听。
// info 注意：Electron 要求 attach 前必须存在至少一个 message 监听，否则抛错，故 attach 前强制校验。

import type { WebContents } from 'electron';
import { EdgeDebuggerTransport } from './edgeViewDebugger';

// info 底层回流消息监听签名（对齐 Electron debugger message 事件：method/params/sessionId）
type TransportMessageListener = (method: string, params: unknown, sessionId?: string) => void;

// info 基于 Electron WebContents.debugger 的真实传输实现
export class ElectronEdgeDebuggerTransport implements EdgeDebuggerTransport {
  private readonly listeners = new Set<TransportMessageListener>();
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

  constructor(private readonly webContents: WebContents) {}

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

  // info 附加到 webContents（Electron 使用 '1.3' 协议版本）
  attach(protocolVersion: string): void {
    if (this.webContents.isDestroyed()) {
      throw new Error('Cannot attach debugger: webContents is destroyed');
    }
    if (this.listeners.size === 0) {
      throw new Error('Cannot attach debugger: register an onMessage listener first');
    }
    if (this.isAttached()) {
      this.webContents.debugger.detach();
    }
    this.webContents.debugger.on('message', this.onDebuggerMessage);
    this.webContents.debugger.attach(protocolVersion);
  }

  // info 分离并移除消息回流监听
  detach(): void {
    this.webContents.debugger.removeListener('message', this.onDebuggerMessage);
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
}