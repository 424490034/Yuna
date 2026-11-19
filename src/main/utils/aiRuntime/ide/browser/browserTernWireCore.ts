// info Tern 线路客户端：通过 node:net 在 Unix 域套接字或 Windows 命名管道上收发 JSONL 帧
// info 只做真实连接与请求关联，不伪造成功；所有失败都以 TernWireError 明确抛出

import { createConnection, type Socket } from 'node:net';
import { StringDecoder } from 'node:string_decoder';
import { DEFAULT_TERN_CONNECT_TIMEOUT_MS, DEFAULT_TERN_MAX_FRAME_BYTES, DEFAULT_TERN_REQUEST_TIMEOUT_MS, TernWireError, messageOf, type TernWireClientOptions, type TernWirePendingRequest, type TernWireRequestOptions } from './browserTernWireTypes';

export { DEFAULT_TERN_CONNECT_TIMEOUT_MS, DEFAULT_TERN_MAX_FRAME_BYTES, DEFAULT_TERN_REQUEST_TIMEOUT_MS, TernWireError } from './browserTernWireTypes';
export type { TernWireClientOptions, TernWireErrorKind, TernWireRequestOptions } from './browserTernWireTypes';

/** Tern JSONL 线路客户端；连接可关闭后按需重连 */
export class TernWireClient {
  /** 目标套接字路径 */
  readonly #socketPath: string;
  /** 连接超时 */
  readonly #connectTimeoutMs: number;
  /** 单请求默认超时 */
  readonly #requestTimeoutMs: number;
  /** 单帧最大字节数 */
  readonly #maxFrameBytes: number;
  /** 当前连接 */
  #socket: Socket | undefined;
  /** 正在建立的连接 */
  #connecting: Promise<Socket> | undefined;
  /** UTF-8 增量解码器 */
  #decoder = new StringDecoder('utf8');
  /** 尚未成行的缓冲 */
  #buffer = '';
  /** 下一个请求编号 */
  #nextId = 1;
  /** 挂起请求表 */
  readonly #pending = new Map<number, TernWirePendingRequest>();

  constructor(options: TernWireClientOptions) {
    this.#socketPath = options.socketPath;
    this.#connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_TERN_CONNECT_TIMEOUT_MS;
    this.#requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_TERN_REQUEST_TIMEOUT_MS;
    this.#maxFrameBytes = options.maxFrameBytes ?? DEFAULT_TERN_MAX_FRAME_BYTES;
  }

  /** 当前是否处于已连接状态 */
  get connected(): boolean {
    return this.#socket !== undefined && !this.#socket.destroyed;
  }

  /** 建立连接；已有连接时直接复用 */
  async connect(): Promise<void> {
    await this.#ensureSocket();
  }

  /** 发送一个请求并等待同编号的响应 */
  async request(body: Record<string, unknown>, options: TernWireRequestOptions = {}): Promise<unknown> {
    /** 本次使用的连接 */
    const socket = await this.#ensureSocket();
    /** 本次请求编号 */
    const id = this.#nextId++;
    /** 已校验的请求行 */
    const line = this.#encodeLine({ ...body, id });
    /** 本次请求超时 */
    const timeoutMs = options.timeoutMs ?? this.#requestTimeoutMs;
    return await new Promise<unknown>((resolve, reject) => {
      /** 请求超时定时器 */
      const timer = setTimeout(() => {
        if (!this.#pending.has(id)) return;
        this.#pending.delete(id);
        reject(new TernWireError('timeout', `请求 ${id} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      timer.unref();
      this.#pending.set(id, { resolve, reject, timer });
      try {
        socket.write(line, (error) => {
          if (error) this.#teardown(new TernWireError('closed', `写入失败：${error.message}`));
        });
      } catch (error) {
        this.#teardown(new TernWireError('closed', `写入失败：${messageOf(error)}`));
      }
    });
  }

  /** 关闭当前连接并拒绝全部挂起请求；后续请求会重新连接 */
  close(): void {
    this.#teardown(new TernWireError('closed', '连接已关闭'));
  }

  /** 确保存在可用连接，必要时新建 */
  async #ensureSocket(): Promise<Socket> {
    if (this.#socket && !this.#socket.destroyed) return this.#socket;
    if (this.#connecting) return await this.#connecting;
    /** 正在建立的连接 */
    const connecting = this.#openSocket();
    this.#connecting = connecting;
    try {
      return await connecting;
    } finally {
      if (this.#connecting === connecting) this.#connecting = undefined;
    }
  }

  /** 打开真实套接字并等待连接完成 */
  #openSocket(): Promise<Socket> {
    return new Promise<Socket>((resolve, reject) => {
      /** 新建的连接 */
      const socket = createConnection({ path: this.#socketPath });
      /** 连接是否已有结论 */
      let settled = false;
      /** 连接超时定时器 */
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new TernWireError('connect', `连接超时（${this.#connectTimeoutMs}ms）：${this.#socketPath}`));
      }, this.#connectTimeoutMs);
      timer.unref();
      socket.once('connect', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.#socket = socket;
        this.#decoder = new StringDecoder('utf8');
        this.#buffer = '';
        resolve(socket);
      });
      socket.on('data', (chunk: Buffer) => {
        if (this.#socket === socket) this.#onData(chunk);
      });
      socket.on('error', (error: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          socket.destroy();
          reject(new TernWireError('connect', `无法连接 ${this.#socketPath}：${error.message}`));
          return;
        }
        if (this.#socket === socket) this.#teardown(new TernWireError('closed', `连接错误：${error.message}`));
      });
      socket.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new TernWireError('connect', '连接在建立前关闭'));
          return;
        }
        if (this.#socket === socket) this.#teardown(new TernWireError('closed', '连接已被对端关闭'));
      });
    });
  }

  /** 序列化请求行并校验帧大小 */
  #encodeLine(frame: Record<string, unknown>): string {
    /** 序列化后的文本 */
    let text: string;
    try {
      text = JSON.stringify(frame);
    } catch (error) {
      throw new TernWireError('invalid', `请求无法序列化为 JSON：${messageOf(error)}`);
    }
    /** 文本字节数 */
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > this.#maxFrameBytes) {
      throw new TernWireError('invalid', `请求帧 ${bytes} 字节超过上限 ${this.#maxFrameBytes}`);
    }
    return `${text}\n`;
  }

  /** 处理套接字到达的字节块，按行切分并校验帧大小 */
  #onData(chunk: Buffer): void {
    this.#buffer += this.#decoder.write(chunk);
    /** 下一个换行位置 */
    let newline = this.#buffer.indexOf('\n');
    while (newline >= 0) {
      /** 去掉换行后的完整帧文本 */
      const line = this.#buffer.slice(0, newline).replace(/\r$/, '');
      this.#buffer = this.#buffer.slice(newline + 1);
      if (Buffer.byteLength(line, 'utf8') > this.#maxFrameBytes) {
        this.#teardown(new TernWireError('protocol', `响应帧超过上限 ${this.#maxFrameBytes} 字节`));
        return;
      }
      this.#handleLine(line);
      if (!this.#socket) return;
      newline = this.#buffer.indexOf('\n');
    }
    if (Buffer.byteLength(this.#buffer, 'utf8') > this.#maxFrameBytes) {
      this.#teardown(new TernWireError('protocol', `响应帧超过上限 ${this.#maxFrameBytes} 字节`));
    }
  }

  /** 解析单行响应并完成对应请求 */
  #handleLine(line: string): void {
    if (line.trim() === '') return;
    /** 解析后的帧对象 */
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      this.#teardown(new TernWireError('protocol', `畸形响应帧：${messageOf(error)}`));
      return;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      this.#teardown(new TernWireError('protocol', '响应帧不是 JSON 对象'));
      return;
    }
    /** 响应帧字段表 */
    const frame = parsed as Record<string, unknown>;
    /** 响应中的请求编号 */
    const id = frame.id;
    if (typeof id !== 'number' || !Number.isInteger(id)) {
      this.#teardown(new TernWireError('protocol', '响应帧缺少整数 id'));
      return;
    }
    /** 对应编号的挂起请求 */
    const pending = this.#pending.get(id);
    if (!pending) return;
    this.#pending.delete(id);
    clearTimeout(pending.timer);
    if ('error' in frame && frame.error !== undefined) {
      /** 远端错误对象 */
      const remote = frame.error;
      const detail =
        typeof remote === 'object' && remote !== null && 'message' in remote && typeof remote.message === 'string'
          ? remote.message
          : '未提供消息';
      pending.reject(new TernWireError('remote', `请求 ${id} 失败：${detail}`));
      return;
    }
    if (!('result' in frame)) {
      pending.reject(new TernWireError('protocol', `响应 ${id} 既无 result 也无 error`));
      return;
    }
    pending.resolve(frame.result);
  }

  /** 拆除连接、清空缓冲并拒绝全部挂起请求 */
  #teardown(error: TernWireError): void {
    /** 被拆除的连接 */
    const socket = this.#socket;
    this.#socket = undefined;
    this.#decoder = new StringDecoder('utf8');
    this.#buffer = '';
    if (socket && !socket.destroyed) socket.destroy();
    /** 需要拒绝的挂起请求快照 */
    const pending = [...this.#pending.values()];
    this.#pending.clear();
    for (const item of pending) {
      clearTimeout(item.timer);
      item.reject(error);
    }
  }
}
