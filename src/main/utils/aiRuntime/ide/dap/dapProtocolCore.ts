/**
 * 调试适配协议（DAP）报文编解码与请求客户端
 *
 * 口径：
 * - 传输为 `Content-Length` 帧，服务端与客户端可双向发起请求；
 * - 解码器支持任意切片到达（半帧不误判），单帧超限即丢弃并记录错误；
 * - 客户端只负责序号分配、请求-响应配对、超时与事件分发，不含 socket。
 */

/** DAP 报文类型 */
export type DapMessageType = 'request' | 'response' | 'event';

/** 请求报文 */
export interface DapRequest {
  /** 报文序号 */
  seq: number;
  /** 类型 */
  type: 'request';
  /** 命令名 */
  command: string;
  /** 命令参数 */
  arguments?: Record<string, unknown>;
}

/** 响应报文 */
export interface DapResponse {
  /** 报文序号 */
  seq: number;
  /** 类型 */
  type: 'response';
  /** 对应请求序号 */
  request_seq: number;
  /** 是否成功 */
  success: boolean;
  /** 命令名 */
  command: string;
  /** 失败说明 */
  message?: string;
  /** 响应体 */
  body?: Record<string, unknown>;
}

/** 事件报文 */
export interface DapEvent {
  /** 报文序号 */
  seq: number;
  /** 类型 */
  type: 'event';
  /** 事件名 */
  event: string;
  /** 事件体 */
  body?: Record<string, unknown>;
}

/** 任意 DAP 报文 */
export type DapMessage = DapRequest | DapResponse | DapEvent;

/** 解码错误 */
export interface DapDecodeError {
  /** 错误码 */
  error: 'header-too-long' | 'missing-length' | 'frame-too-large' | 'invalid-json' | 'unknown-type';
  /** 原始片段（截断） */
  raw: string;
}

/** 帧解码器 */
export interface DapFrameDecoder {
  /** 追加数据并取出完整报文 */
  push(chunk: string | Buffer): DapMessage[];
  /** 取出累计错误 */
  errors(): DapDecodeError[];
  /** 未消费字节数 */
  pendingBytes(): number;
  /** 重置缓冲与错误 */
  reset(): void;
}

/** 客户端选项 */
export interface DapClientOptions {
  /** 单请求超时（毫秒） */
  timeoutMs?: number;
  /** 单帧上限（字节） */
  maxFrameBytes?: number;
}

/** 客户端契约 */
export interface DapClient {
  /** 分配下一个序号 */
  nextSeq(): number;
  /** 编码请求帧文本 */
  encodeRequest(command: string, args?: Record<string, unknown>): string;
  /** 处理一条入站报文 */
  handleMessage(message: DapMessage): void;
  /** 发起请求 */
  request(command: string, args?: Record<string, unknown>): Promise<DapResponse>;
  /** 订阅事件（返回取消函数） */
  onEvent(listener: (event: DapEvent) => void): () => void;
  /** 释放全部在途请求 */
  dispose(reason: string): void;
  /** 在途请求数 */
  pendingCount(): number;
}

/** 帧头结束标记 */
const HEADER_END = Buffer.from('\r\n\r\n', 'ascii');

/** 帧头最大长度 */
const HEADER_MAX_BYTES = 4096;

/** 默认单帧上限 */
const DEFAULT_MAX_FRAME_BYTES = 16 * 1024 * 1024;

/** 默认请求超时 */
const DEFAULT_TIMEOUT_MS = 15000;

/** 解析结果是否为对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 编号化报文 */
function normalizeMessage(parsed: unknown): DapMessage | undefined {
  if (!isRecord(parsed)) return undefined;
  const seq = parsed.seq;
  const type = parsed.type;
  if (typeof seq !== 'number' || typeof type !== 'string') return undefined;
  if (type === 'request' && typeof parsed.command === 'string') {
    return {
      seq,
      type,
      command: parsed.command,
      arguments: isRecord(parsed.arguments) ? parsed.arguments : undefined,
    };
  }
  if (type === 'response' && typeof parsed.command === 'string' && typeof parsed.request_seq === 'number') {
    return {
      seq,
      type,
      request_seq: parsed.request_seq,
      success: parsed.success === true,
      command: parsed.command,
      message: typeof parsed.message === 'string' ? parsed.message : undefined,
      body: isRecord(parsed.body) ? parsed.body : undefined,
    };
  }
  if (type === 'event' && typeof parsed.event === 'string') {
    return { seq, type, event: parsed.event, body: isRecord(parsed.body) ? parsed.body : undefined };
  }
  return undefined;
}

/**
 * 创建帧解码器
 *
 * @param maxFrameBytes 单帧上限
 * @returns 解码器
 */
export function createDapFrameDecoder(maxFrameBytes = DEFAULT_MAX_FRAME_BYTES): DapFrameDecoder {
  let buffer: Buffer = Buffer.alloc(0);
  const collected: DapDecodeError[] = [];

  /** 记录错误 */
  const fail = (error: DapDecodeError['error'], raw: string): void => {
    collected.push({ error, raw: raw.slice(0, 200) });
  };

  /** 追加数据 */
  const push = (chunk: string | Buffer): DapMessage[] => {
    const incoming = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    buffer = buffer.length === 0 ? incoming : Buffer.concat([buffer, incoming]);
    const messages: DapMessage[] = [];

    for (;;) {
      const headerEnd = buffer.indexOf(HEADER_END);
      if (headerEnd < 0) {
        if (buffer.length > HEADER_MAX_BYTES) {
          fail('header-too-long', buffer.toString('utf8'));
          buffer = Buffer.alloc(0);
        }
        break;
      }
      const header = buffer.subarray(0, headerEnd).toString('ascii');
      const matched = /content-length:\s*(\d+)/i.exec(header);
      if (!matched) {
        fail('missing-length', header);
        buffer = buffer.subarray(headerEnd + HEADER_END.length);
        continue;
      }
      const length = Number(matched[1]);
      const bodyStart = headerEnd + HEADER_END.length;
      if (!Number.isFinite(length) || length > maxFrameBytes) {
        fail('frame-too-large', header);
        buffer = Buffer.alloc(0);
        break;
      }
      if (buffer.length < bodyStart + length) break;

      const raw = buffer.subarray(bodyStart, bodyStart + length).toString('utf8');
      buffer = buffer.subarray(bodyStart + length);
      try {
        const message = normalizeMessage(JSON.parse(raw) as unknown);
        if (message) messages.push(message);
        else fail('unknown-type', raw);
      } catch {
        fail('invalid-json', raw);
      }
    }
    return messages;
  };

  return {
    push,
    errors: () => collected.slice(),
    pendingBytes: () => buffer.length,
    reset: () => {
      buffer = Buffer.alloc(0);
      collected.length = 0;
    },
  };
}

/** 在途请求记录 */
interface PendingRequest {
  /** 命令名 */
  command: string;
  /** 成功回调 */
  resolve: (response: DapResponse) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
  /** 超时定时器 */
  timer: ReturnType<typeof setTimeout>;
}

/**
 * 创建 DAP 客户端
 *
 * @param options 选项
 * @returns 客户端
 */
export function createDapClient(options: DapClientOptions = {}): DapClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxFrameBytes = options.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES;
  const pending = new Map<number, PendingRequest>();
  const listeners = new Set<(event: DapEvent) => void>();
  let seq = 1;
  let disposed = false;

  /** 分配序号 */
  const nextSeq = (): number => seq++;

  /** 编码请求帧 */
  const encodeRequest = (command: string, args?: Record<string, unknown>): string => {
    const payload: DapRequest = { seq: nextSeq(), type: 'request', command };
    if (args) payload.arguments = args;
    const json = JSON.stringify(payload);
    return `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`;
  };

  /** 处理响应 */
  const settle = (message: DapResponse): void => {
    const record = pending.get(message.request_seq);
    if (!record) return;
    pending.delete(message.request_seq);
    clearTimeout(record.timer);
    if (message.success) record.resolve(message);
    else record.reject(new Error(message.message ?? `${message.command} 失败`));
  };

  /** 处理入站报文 */
  const handleMessage = (message: DapMessage): void => {
    if (message.type === 'response') {
      settle(message);
      return;
    }
    if (message.type === 'event') {
      for (const listener of listeners) listener(message);
    }
  };

  /** 发起请求 */
  const request = (command: string, args?: Record<string, unknown>): Promise<DapResponse> => {
    if (disposed) return Promise.reject(new Error('客户端已释放'));
    const requestSeq = seq++;
    const payload: DapRequest = { seq: requestSeq, type: 'request', command };
    if (args) payload.arguments = args;
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > maxFrameBytes) {
      return Promise.reject(new Error('请求帧超限'));
    }
    return new Promise<DapResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestSeq);
        reject(new Error(`${command} 超时`));
      }, timeoutMs);
      pending.set(requestSeq, { command, resolve, reject, timer });
    });
  };

  /** 订阅事件 */
  const onEvent = (listener: (event: DapEvent) => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  /** 释放客户端 */
  const dispose = (reason: string): void => {
    disposed = true;
    for (const [id, record] of pending) {
      clearTimeout(record.timer);
      record.reject(new Error(reason));
      pending.delete(id);
    }
    listeners.clear();
  };

  return {
    nextSeq,
    encodeRequest,
    handleMessage,
    request,
    onEvent,
    dispose,
    pendingCount: () => pending.size,
  };
}
