// info 侧栏 React 版 worker 端口：请求编号/超时、对话帧分发、断线重连
import type { PanelFrame } from './types';

/** 最小 chrome 端口（扩展内无 @types/chrome，就地声明） */
interface ChromePort {
  postMessage(message: unknown): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

/** chrome 运行时最小面（declare 仅声明，运行时读全局） */
declare const chrome: {
  runtime: {
    connect(info: { name: string }): ChromePort;
  };
  windows: {
    getCurrent(): Promise<{ id?: number }>;
  };
  storage: {
    local: {
      get(keys: string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
  };
};

/** 面板持久化键 */
const PANEL_STORE_KEY = 'yuna.panel.react';

/**
 * 读取持久化面板状态
 * @returns 状态对象；缺失返回 null
 */
export async function loadPanelStore(): Promise<Record<string, unknown> | null> {
  try {
    const all = await chrome.storage.local.get([PANEL_STORE_KEY]);
    const value = all[PANEL_STORE_KEY];
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * 写入持久化面板状态
 * @param value 状态对象
 */
export async function savePanelStore(value: Record<string, unknown>): Promise<void> {
  try {
    await chrome.storage.local.set({ [PANEL_STORE_KEY]: value });
  } catch {
    // info 持久化失败不阻断交互
  }
}

/** 请求超时（毫秒） */
const REQUEST_TIMEOUT_MS = 15000;

/** 端口名（= 后台 PANEL_PORT） */
const PANEL_PORT = 'yuna-panel';

/** 待回执条目 */
interface PendingEntry {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

/** worker 端口封装 */
export class WorkerPort {
  private port: ChromePort | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingEntry>();

  constructor(
    private readonly onFrame: (frame: PanelFrame) => void,
    private readonly onConnectionChange?: (connected: boolean) => void,
    private readonly onTeachStep?: (step: unknown) => void,
  ) {}

  /** 建立连接 */
  connect(): void {
    const port = chrome.runtime.connect({ name: PANEL_PORT });
    this.port = port;
    port.onMessage.addListener((message) => this.handleMessage(message));
    port.onDisconnect.addListener(() => this.handleDisconnect());
    port.postMessage({ kind: 'hello' });
    this.onConnectionChange?.(true);
  }

  /** 读取当前窗口 id（无则返回 null） */
  async currentWindowId(): Promise<number | null> {
    try {
      const current = await chrome.windows.getCurrent();
      return typeof current.id === 'number' ? current.id : null;
    } catch {
      return null;
    }
  }

  /** 发送请求 */
  request(body: Record<string, unknown>): Promise<unknown> {
    const port = this.port;
    if (!port) {
      return Promise.reject(new Error('后台服务未连接'));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('后台响应超时'));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      try {
        port.postMessage({ kind: 'request', id, request: body });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** 处理后台消息 */
  private handleMessage(message: unknown): void {
    if (!message || typeof message !== 'object') {
      return;
    }
    const record = message as Record<string, unknown>;
    if (record.kind === 'event') {
      this.handleEvent(record.event);
      return;
    }
    if (record.kind === 'response' && typeof record.id === 'number') {
      const entry = this.pending.get(record.id);
      if (!entry) {
        return;
      }
      this.pending.delete(record.id);
      clearTimeout(entry.timer);
      if (record.ok === true) {
        entry.resolve(record.result);
      } else {
        entry.reject(new Error(typeof record.error === 'string' ? record.error : '请求失败'));
      }
    }
  }

  /** 处理对话帧事件 */
  private handleEvent(event: unknown): void {
    if (!event || typeof event !== 'object') {
      return;
    }
    const record = event as Record<string, unknown>;
    if (record.event === 'panel' && record.frame) {
      this.onFrame(record.frame as PanelFrame);
      return;
    }
    if (record.event === 'teachStep' && record.step) {
      this.onTeachStep?.(record.step);
    }
  }

  /** 处理断线重连 */
  private handleDisconnect(): void {
    this.port = null;
    this.pending.forEach((entry) => {
      clearTimeout(entry.timer);
      entry.reject(new Error('后台端口已断开'));
    });
    this.pending.clear();
    this.onConnectionChange?.(false);
    setTimeout(() => this.connect(), 1500);
  }
}
