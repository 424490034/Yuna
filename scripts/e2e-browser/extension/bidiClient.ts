// info Firefox WebDriver BiDi 客户端：命令收发、连接重试与远端值转换
import WebSocket, { type RawData } from 'ws';

// info BiDi 响应消息
interface BidiResponse {
  // info 请求序号
  id?: number;
  // info 消息类型
  type?: string;
  // info 成功结果
  result?: unknown;
  // info 错误码
  error?: string;
  // info 错误描述
  message?: string;
}

// info 等待中的请求
interface PendingCommand {
  // info 成功回调
  resolve: (value: unknown) => void;
  // info 失败回调
  reject: (error: Error) => void;
}

// info 延时等待
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// info BiDi 连接封装
export class BidiClient {
  // info 下一个请求序号
  private nextId = 1;

  // info 等待中的请求表
  private readonly pending = new Map<number, PendingCommand>();

  // info 是否已关闭
  private closed = false;

  private constructor(private readonly socket: WebSocket) {
    socket.on('message', (data: RawData) => this.receive(data));
    socket.on('close', () => this.failAll(new Error('BiDi 连接已关闭')));
    socket.on('error', (error: Error) => this.failAll(error));
  }

  /** 建立连接 */
  static async connect(url: string): Promise<BidiClient> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', (error) => reject(error));
    });
    return new BidiClient(socket);
  }

  /** 发送命令并等待结果 */
  command(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (this.closed) {
      return Promise.reject(new Error('BiDi 连接已关闭'));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** 关闭连接 */
  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.failAll(new Error('BiDi 连接已关闭'));
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2000);
      this.socket.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      this.socket.close();
    });
  }

  /** 处理收到的消息 */
  private receive(raw: RawData): void {
    let message: BidiResponse;
    try {
      message = JSON.parse(String(raw)) as BidiResponse;
    } catch {
      return;
    }
    const id = message.id;
    if (typeof id !== 'number') {
      return;
    }
    const waiter = this.pending.get(id);
    if (!waiter) {
      return;
    }
    this.pending.delete(id);
    if (message.type === 'error') {
      waiter.reject(
        new Error(`${message.error ?? 'BiDi 错误'}: ${message.message ?? ''}`),
      );
      return;
    }
    waiter.resolve(message.result);
  }

  /** 失败所有等待中的请求 */
  private failAll(error: Error): void {
    this.pending.forEach((waiter) => waiter.reject(error));
    this.pending.clear();
  }
}

/**
 * 在超时窗口内重试连接 BiDi 端点
 * @param url 端点地址
 * @param timeoutMs 超时
 * @returns 连接
 */
export async function connectBidi(
  url: string,
  timeoutMs = 20_000,
): Promise<BidiClient> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      return await BidiClient.connect(url);
    } catch (error) {
      lastError = error;
      await sleep(100);
    }
  }
  throw new Error('Firefox BiDi 未启动', { cause: lastError });
}

/**
 * 将 BiDi 远端值转换为普通 JavaScript 值
 * @param value 远端值
 * @returns 普通值
 */
export function toPlainValue(value: unknown): unknown {
  if (!value || typeof value !== 'object') {
    return value;
  }
  const remote = value as { type?: string; value?: unknown };
  if (remote.type === 'undefined' || remote.type === 'null') {
    return null;
  }
  if (remote.type === 'array' && Array.isArray(remote.value)) {
    return remote.value.map(toPlainValue);
  }
  if (
    (remote.type === 'object' || remote.type === 'map') &&
    Array.isArray(remote.value)
  ) {
    return Object.fromEntries(
      remote.value.map((entry) => {
        const pair = entry as [string, unknown];
        return [pair[0], toPlainValue(pair[1])];
      }),
    );
  }
  return remote.value;
}
