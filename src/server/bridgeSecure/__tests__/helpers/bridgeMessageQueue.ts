// 测试客户端的 WebSocket 消息队列

import type { WebSocket } from 'ws';

/** 入站消息 */
interface Incoming {
  /** 文本或二进制 */
  kind: 'text' | 'binary';
  /** 文本内容 */
  text: string;
  /** 二进制内容 */
  data: Uint8Array;
}

/** 消息等待队列 */
export class MessageQueue {
  private readonly messages: Incoming[] = [];
  private readonly waiters: Array<{
    resolve: (message: Incoming) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];
  private closed = false;

  constructor(ws: WebSocket) {
    ws.on('message', (data, isBinary) => {
      const buffer = Buffer.isBuffer(data)
        ? data
        : Array.isArray(data)
          ? Buffer.concat(data)
          : Buffer.from(data);
      this.push({
        kind: isBinary ? 'binary' : 'text',
        text: isBinary ? '' : buffer.toString('utf8'),
        data: new Uint8Array(buffer),
      });
    });
    ws.on('close', () => this.close());
    ws.on('error', () => this.close());
  }

  /** 读取下一条文本消息 */
  async nextText(timeoutMs = 5000): Promise<string> {
    const message = await this.next(timeoutMs);
    if (message.kind !== 'text') {
      throw new Error('期望文本帧');
    }
    return message.text;
  }

  /** 读取下一条二进制消息 */
  async nextBinary(timeoutMs = 5000): Promise<Uint8Array> {
    const message = await this.next(timeoutMs);
    if (message.kind !== 'binary') {
      throw new Error('期望二进制帧');
    }
    return message.data;
  }

  /** 读取下一条消息 */
  next(timeoutMs = 5000): Promise<Incoming> {
    const queued = this.messages.shift();
    if (queued) {
      return Promise.resolve(queued);
    }
    if (this.closed) {
      return Promise.reject(new Error('连接已关闭'));
    }
    return new Promise<Incoming>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('等待消息超时'));
      }, timeoutMs);
      this.waiters.push({ resolve, reject, timer });
    });
  }

  /** 写入或交给等待者 */
  private push(message: Incoming): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(message);
      return;
    }
    this.messages.push(message);
  }

  /** 标记关闭并拒绝等待 */
  private close(): void {
    this.closed = true;
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('连接已关闭'));
    }
  }
}

/** 解析文本帧为对象 */
export const parseObject = (text: string): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('帧不是对象');
  }
  return parsed as Record<string, unknown>;
};

/** 读取字符串字段 */
export const readString = (
  body: Record<string, unknown>,
  field: string,
): string => {
  const value = body[field];
  if (typeof value !== 'string') {
    throw new Error(`缺少字段 ${field}`);
  }
  return value;
};
