import { BrowserWindow, ipcMain } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import { aiLogger } from '../../../logger';

// info 终端 IPC 桥接 — 主进程 Agent 工具 → 渲染进程 xterm 实例的通信通道

// info IPC 请求类型
interface IpcRequest {
  requestId: string;
  type: 'readOutput' | 'writeCommand' | 'unlock';
  terminalKey: string;
  command?: string;
}

// info IPC 响应类型
interface IpcResponse {
  requestId: string;
  success: boolean;
  output?: string;
  error?: string;
}

// info 待处理请求
interface PendingRequest {
  resolve: (value: string) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
}

// info 请求超时（毫秒）
const IPC_TIMEOUT_MS = 30000;

export class TerminalIpcBridge {
  // info 待处理请求映射
  private pendingRequests = new Map<string, PendingRequest>();

  // info 终端类型 → 目标 BrowserWindow 映射
  // info terminal（老版）使用主窗口，terminalIntegration（新版）使用独立窗口
  private terminalWindows = new Map<string, BrowserWindow>();

  // info 已注册 IPC 监听器标志
  private listenerRegistered = false;

  /**
   * 注册终端窗口
   * @param terminalKey 终端标识
   * @param window 目标 BrowserWindow
   */
  registerWindow(terminalKey: string, window: BrowserWindow): void {
    this.terminalWindows.set(terminalKey, window);
    this.ensureListener();
  }

  /**
   * 注销终端窗口
   * @param terminalKey 终端标识
   */
  unregisterWindow(terminalKey: string): void {
    this.terminalWindows.delete(terminalKey);

    // info 清理该终端的待处理请求
    for (const [requestId, pending] of this.pendingRequests) {
      if (requestId.includes(terminalKey)) {
        clearTimeout(pending.timer);
        pending.reject(new Error('终端窗口已关闭'));
        this.pendingRequests.delete(requestId);
      }
    }
  }

  /**
   * 获取当前活跃终端 key（第一个已注册的终端窗口）
   * 用于子智能体继承终端工具时动态绑定真实终端，避免占位 key
   * 无注册终端时抛出明确错误
   */
  getActiveTerminalKey(): string {
    const keys = Array.from(this.terminalWindows.keys());
    if (keys.length === 0) {
      throw new Error('当前没有已注册的终端窗口，无法执行终端操作');
    }
    return keys[0];
  }

  /**
   * 解锁终端输入（AI 写入完成后释放用户输入，避免终端被永久锁定）
   * @param terminalKey 终端标识
   */
  unlock(terminalKey: string): void {
    const targetWindow = this.terminalWindows.get(terminalKey);
    if (!targetWindow || targetWindow.isDestroyed()) {
      return;
    }
    // info 解锁为通知语义：不等待渲染层回执，避免收尾阶段阻塞
    targetWindow.webContents.send('terminal:ai:request', {
      requestId: `unlock-${terminalKey}-${uuidv4()}`,
      type: 'unlock',
      terminalKey,
    } as IpcRequest);
  }

  /**
   * 读取终端输出
   * @param terminalKey 终端标识
   * @returns 终端缓冲区文本内容
   */
  async readOutput(terminalKey: string): Promise<string> {
    const targetWindow = this.terminalWindows.get(terminalKey);
    if (!targetWindow || targetWindow.isDestroyed()) {
      throw new Error(`终端 ${terminalKey} 不可用，无法读取输出`);
    }

    const requestId = `read-${terminalKey}-${uuidv4()}`;

    return new Promise<string>((resolve, reject) => {
      // info 设置超时
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error('读取终端输出超时 (30s)'));
      }, IPC_TIMEOUT_MS);

      this.pendingRequests.set(requestId, { resolve, reject, timer });

      // info 发送读取请求到渲染进程
      targetWindow.webContents.send('terminal:ai:request', {
        requestId,
        type: 'readOutput',
        terminalKey,
      } as IpcRequest);
    });
  }

  /**
   * 在终端中执行命令
   * @param terminalKey 终端标识
   * @param command 要执行的命令字符串
   * @returns 命令执行后的终端输出
   */
  async writeCommand(terminalKey: string, command: string): Promise<string> {
    const targetWindow = this.terminalWindows.get(terminalKey);
    if (!targetWindow || targetWindow.isDestroyed()) {
      throw new Error(`终端 ${terminalKey} 不可用，无法写入命令`);
    }

    const requestId = `write-${terminalKey}-${uuidv4()}`;

    return new Promise<string>((resolve, reject) => {
      // info 设置超时
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error('执行终端命令超时 (30s)'));
      }, IPC_TIMEOUT_MS);

      this.pendingRequests.set(requestId, { resolve, reject, timer });

      // info 发送写入命令请求到渲染进程
      targetWindow.webContents.send('terminal:ai:request', {
        requestId,
        type: 'writeCommand',
        terminalKey,
        command,
      } as IpcRequest);
    });
  }

  /**
   * 处理来自渲染进程的 IPC 响应
   * 渲染进程处理完请求后调用 ipcRenderer.send('terminal:ai:response', ...)
   */
  private handleIpcResponse(event: Electron.IpcMainEvent, response: IpcResponse): void {
    const { requestId, success, output, error } = response;
    const pending = this.pendingRequests.get(requestId);

    if (!pending) {
      return; // info 可能已超时被清理
    }

    // info 安全校验：验证响应来源窗口是否匹配请求的目标窗口
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    // info 从 requestId 中提取 terminalKey（格式: read-{terminalKey}-{uuid}）
    const terminalKeyFromRequest = requestId.includes('-')
      ? requestId.split('-').slice(1, -5).join('-')
      : '';
    const targetWindow = terminalKeyFromRequest
      ? this.terminalWindows.get(terminalKeyFromRequest)
      : undefined;

    if (targetWindow && senderWindow && senderWindow.id !== targetWindow.id) {
      aiLogger.warn(
        `[TerminalIpcBridge] IPC 响应来源窗口不匹配: ` +
        `expected windowId=${targetWindow.id}, got windowId=${senderWindow.id}, requestId=${requestId}`,
      );
      return; // info 忽略来自非目标窗口的响应
    }

    clearTimeout(pending.timer);
    this.pendingRequests.delete(requestId);

    if (success && output !== undefined) {
      pending.resolve(output);
    } else {
      pending.reject(new Error(error || '终端操作失败'));
    }
  }

  /**
   * 确保 IPC 响应监听器已注册
   */
  private ensureListener(): void {
    if (this.listenerRegistered) {
      return;
    }

    ipcMain.on('terminal:ai:response', this.handleIpcResponse.bind(this));
    this.listenerRegistered = true;

    aiLogger.info('[TerminalIpcBridge] IPC 响应监听器已注册');
  }

  /**
   * 销毁桥接实例（清理所有待处理请求）
   */
  destroy(): void {
    for (const [, pending] of this.pendingRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error('IPC 桥接已销毁'));
    }
    this.pendingRequests.clear();
    this.terminalWindows.clear();
  }
}

// info 全局单例
let bridgeInstance: TerminalIpcBridge | null = null;

// info 获取 TerminalIpcBridge 单例
export function getTerminalIpcBridge(): TerminalIpcBridge {
  if (!bridgeInstance) {
    bridgeInstance = new TerminalIpcBridge();
  }
  return bridgeInstance;
}

// info 重置单例（测试用）
export function resetTerminalIpcBridge(): void {
  if (bridgeInstance) {
    bridgeInstance.destroy();
  }
  bridgeInstance = null;
}
