/**
 * responsesWebSocketTransportCore — Responses WebSocket 物理通道
 *
 * 职责：单条物理连接的建连、发送、按帧读取与超时/取消/异常收敛。
 * 不含重试与回退策略（由上层通道内核决定），socket 构造可注入以便测试。
 */

import WebSocket from 'ws';

/** socket 处于 OPEN 的 readyState 值 */
export const RESPONSES_SOCKET_OPEN = 1;

/** 帧队列上限（在途请求期间积压帧的硬上限，防无界内存增长） */
export const RESPONSES_WS_MAX_QUEUED_FRAMES = 256;

/** 传输错误原因（供上层判定是否可回退） */
export type ResponsesWebSocketErrorReason =
  | 'closed'
  | 'socket-error'
  | 'timeout'
  | 'connect-timeout'
  | 'aborted'
  | 'send'
  | 'protocol'
  | 'unavailable';

/** 传输错误发生阶段 */
export type ResponsesWebSocketErrorPhase = 'connect' | 'first-event' | 'idle';

/** 物理通道错误（不含业务语义；statusCode 用于握手失败时保留 HTTP 状态语义） */
export class ResponsesWebSocketTransportError extends Error {
  readonly reason: ResponsesWebSocketErrorReason;
  readonly phase: ResponsesWebSocketErrorPhase;
  /** 握手阶段解析到的 HTTP 状态码（非握手失败时为 undefined） */
  readonly statusCode?: number;

  constructor(
    reason: ResponsesWebSocketErrorReason,
    phase: ResponsesWebSocketErrorPhase,
    message: string,
    statusCode?: number,
  ) {
    super(message);
    this.name = 'ResponsesWebSocketTransportError';
    this.reason = reason;
    this.phase = phase;
    this.statusCode = statusCode;
  }
}

/** 握手拒绝状态码提取（ws 以 "Unexpected server response: 401" 形式报错） */
function readHandshakeStatusCode(message: string | undefined): number | undefined {
  if (!message) {
    return undefined;
  }
  const matched = /unexpected server response:?\s*(\d{3})/i.exec(message);
  if (!matched) {
    return undefined;
  }
  const status = Number(matched[1]);
  return status >= 100 && status <= 599 ? status : undefined;
}

/** 入站消息事件（仅取 data） */
export interface ResponsesSocketMessageEvent {
  data: unknown;
}

/** 关闭事件（仅取 code/reason） */
export interface ResponsesSocketCloseEvent {
  code?: number;
  reason?: string;
}

/** 错误事件（仅取 message） */
export interface ResponsesSocketErrorEvent {
  message?: string;
}

/** 可注入的最小 socket 形状（与 ws 客户端的事件属性兼容） */
export interface ResponsesSocketLike {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: ResponsesSocketMessageEvent) => void) | null;
  onerror: ((event: ResponsesSocketErrorEvent) => void) | null;
  onclose: ((event: ResponsesSocketCloseEvent) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/** socket 工厂（测试注入假 socket） */
export type ResponsesSocketFactory = (url: string, headers: Record<string, string>) => ResponsesSocketLike;

/** 默认 Node ws 工厂（继承系统代理环境由 ws 自身处理） */
export function createNodeResponsesSocketFactory(): ResponsesSocketFactory {
  return (url, headers) => new WebSocket(url, { headers }) as unknown as ResponsesSocketLike;
}

/** HTTP(S) 端点转 WS(S)，保留路径与查询串 */
export function toResponsesWebSocketUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol === 'https:') {
    parsed.protocol = 'wss:';
  } else if (parsed.protocol === 'http:') {
    parsed.protocol = 'ws:';
  }
  return parsed.toString();
}

/** 判断帧是否为 Responses 终止帧（到此后本次交换结束） */
export function isResponsesTerminalFrame(frame: Record<string, unknown>): boolean {
  const type = frame.type;
  return (
    type === 'response.completed' ||
    type === 'response.done' ||
    type === 'response.incomplete' ||
    type === 'response.failed' ||
    type === 'error'
  );
}

/** 从帧内读取响应 id（response.created / 终止帧携带） */
export function readResponsesFrameResponseId(frame: Record<string, unknown>): string | undefined {
  const response = frame.response;
  if (!response || typeof response !== 'object') {
    return undefined;
  }
  const id = (response as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

/** 内部等待槽（单消费者） */
interface FrameWaiter {
  resolve: () => void;
  timedOut: boolean;
  timer: NodeJS.Timeout;
}

/** 建连参数 */
export interface ResponsesWebSocketConnectionOptions {
  /** WS(S) 端点 */
  url: string;
  /** 握手请求头（鉴权等） */
  headers: Record<string, string>;
  /** 建连超时 */
  connectTimeoutMs: number;
  /** 首帧超时 */
  firstEventTimeoutMs: number;
  /** 帧间空闲超时 */
  idleTimeoutMs: number;
  /** 空闲连接可复用窗口 */
  idleReuseMs: number;
  /** 帧队列上限（缺省 RESPONSES_WS_MAX_QUEUED_FRAMES） */
  maxQueuedFrames?: number;
  /** socket 工厂 */
  createSocket: ResponsesSocketFactory;
}

/**
 * 单条物理连接：一次最多一个在途请求，帧入队后由消费方按序取走。
 * 连接异常后不可复用；正常终止后可继续复用（由上层池决定是否保留）。
 */
export class ResponsesWebSocketConnection {
  readonly #options: ResponsesWebSocketConnectionOptions;
  readonly #maxQueuedFrames: number;
  #socket: ResponsesSocketLike | null = null;
  #queue: Record<string, unknown>[] = [];
  #waiter: FrameWaiter | null = null;
  #closedError: ResponsesWebSocketTransportError | undefined;
  #active = false;
  #lastFrameAt = 0;
  #lastTerminalResponseId: string | undefined;

  constructor(options: ResponsesWebSocketConnectionOptions) {
    this.#options = options;
    this.#maxQueuedFrames = options.maxQueuedFrames ?? RESPONSES_WS_MAX_QUEUED_FRAMES;
  }

  /** 连接是否处于可用打开态 */
  get isOpen(): boolean {
    return this.#closedError === undefined && this.#socket?.readyState === RESPONSES_SOCKET_OPEN;
  }

  /** 是否有在途请求 */
  get isActive(): boolean {
    return this.#active;
  }

  /** 连接是否健康可复用（未出错 + 未在途 + 空闲窗口内） */
  isHealthyForReuse(): boolean {
    if (!this.isOpen || this.#active) {
      return false;
    }
    return this.#lastFrameAt > 0 && Date.now() - this.#lastFrameAt <= this.#options.idleReuseMs;
  }

  /** 建连（重复调用幂等） */
  async connect(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw new ResponsesWebSocketTransportError('aborted', 'connect', '响应流已被取消');
    }
    if (this.isOpen) {
      return;
    }
    if (this.#closedError) {
      throw this.#closedError;
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let connecting = true;
      const cleanup = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      const finish = (error?: ResponsesWebSocketTransportError): void => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };
      const onAbort = (): void => {
        const error = new ResponsesWebSocketTransportError('aborted', 'connect', '响应流已被取消');
        this.#retire(error);
        finish(error);
      };
      const timer = setTimeout(() => {
        const error = new ResponsesWebSocketTransportError('connect-timeout', 'connect', 'WebSocket 建连超时');
        this.#retire(error);
        finish(error);
      }, this.#options.connectTimeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });

      let socket: ResponsesSocketLike;
      try {
        socket = this.#options.createSocket(this.#options.url, this.#options.headers);
      } catch (error) {
        const failure = new ResponsesWebSocketTransportError(
          'socket-error',
          'connect',
          `WebSocket 建连失败: ${error instanceof Error ? error.message : String(error)}`,
        );
        this.#retire(failure);
        finish(failure);
        return;
      }
      this.#socket = socket;
      socket.onopen = (): void => {
        connecting = false;
        this.#lastFrameAt = Date.now();
        finish();
      };
      socket.onmessage = (event): void => {
        this.#handleMessage(event.data);
      };
      socket.onerror = (event): void => {
        // info 已退役连接（超时/取消/主动关闭）不再消费 socket 的后续事件
        if (this.#closedError) {
          return;
        }
        const error = new ResponsesWebSocketTransportError(
          'socket-error',
          connecting ? 'connect' : 'idle',
          `WebSocket 异常: ${event?.message ?? 'unknown'}`,
          connecting ? readHandshakeStatusCode(event?.message) : undefined,
        );
        this.#retire(error);
        if (connecting) {
          finish(error);
        }
      };
      socket.onclose = (event): void => {
        // info 已退役连接不再把物理关闭当作新的失败原因
        if (this.#closedError) {
          return;
        }
        const error = new ResponsesWebSocketTransportError(
          'closed',
          connecting ? 'connect' : 'idle',
          `WebSocket 已关闭 (${event?.code ?? 'unknown'})`,
        );
        this.#retire(error);
        if (connecting) {
          finish(error);
        }
      };
    });
  }

  /**
   * 发送响应请求并逐帧产出协议事件（到终止帧结束）。
   * 取消时发送取消帧并关闭连接；异常/超时抛传输错误。
   */
  async *events(payload: Record<string, unknown>, signal?: AbortSignal): AsyncGenerator<Record<string, unknown>> {
    if (!this.isOpen) {
      throw new ResponsesWebSocketTransportError('unavailable', 'first-event', 'WebSocket 连接不可用');
    }
    if (this.#active) {
      throw new ResponsesWebSocketTransportError('unavailable', 'first-event', 'WebSocket 连接已被占用');
    }
    if (signal?.aborted) {
      throw new ResponsesWebSocketTransportError('aborted', 'first-event', '响应流已被取消');
    }
    this.#active = true;
    // info 新请求前丢弃上一条已完成响应残留的帧，避免串流
    this.#queue = [];
    // info 上一响应 id：用于过滤同连接内迟到的旧响应帧
    const priorResponseId = this.#lastTerminalResponseId;
    let first = true;
    const onAbort = (): void => {
      this.cancel();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      this.send(payload);
      while (true) {
        const timeoutMs = first ? this.#options.firstEventTimeoutMs : this.#options.idleTimeoutMs;
        const phase: ResponsesWebSocketErrorPhase = first ? 'first-event' : 'idle';
        const frame = await this.#nextFrame(timeoutMs, phase);
        if (signal?.aborted) {
          throw new ResponsesWebSocketTransportError('aborted', phase, '响应流已被取消');
        }
        if (priorResponseId !== undefined && readResponsesFrameResponseId(frame) === priorResponseId) {
          continue;
        }
        first = false;
        this.#lastFrameAt = Date.now();
        if (isResponsesTerminalFrame(frame)) {
          this.#lastTerminalResponseId = readResponsesFrameResponseId(frame) ?? this.#lastTerminalResponseId;
          yield frame;
          return;
        }
        yield frame;
      }
    } catch (error) {
      // info 取消统一归一为 aborted，供上层区分「用户中止」与「传输失败」
      if (signal?.aborted) {
        throw new ResponsesWebSocketTransportError('aborted', 'idle', '响应流已被取消');
      }
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      this.#active = false;
    }
  }

  /** 发送取消帧并关闭连接（用户中止语义：不标记冷却） */
  cancel(): void {
    if (this.isOpen) {
      try {
        this.send({ type: 'response.cancel' });
      } catch {
        // info 取消帧尽力而为，连接随即关闭
      }
    }
    this.close('cancelled');
  }

  /** 主动关闭连接 */
  close(reason: string): void {
    this.#retire(
      new ResponsesWebSocketTransportError(
        'closed',
        this.#active ? 'idle' : 'connect',
        `WebSocket 主动关闭 (${reason})`,
      ),
    );
  }

  /** 发送控制帧（请求或取消） */
  private send(frame: Record<string, unknown>): void {
    const socket = this.#socket;
    if (!socket || socket.readyState !== RESPONSES_SOCKET_OPEN || this.#closedError) {
      throw new ResponsesWebSocketTransportError('send', 'idle', 'WebSocket 连接不可写');
    }
    try {
      socket.send(JSON.stringify(frame));
    } catch (error) {
      throw new ResponsesWebSocketTransportError(
        'send',
        'idle',
        `WebSocket 发送失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** 解析入站帧（非 JSON 视为协议错误并关闭） */
  #handleMessage(data: unknown): void {
    this.#lastFrameAt = Date.now();
    let text: string;
    try {
      text = typeof data === 'string' ? data : Buffer.from(data as ArrayBuffer).toString('utf8');
    } catch {
      this.#failQueue(new ResponsesWebSocketTransportError('protocol', 'idle', 'WebSocket 帧无法解码'));
      return;
    }
    if (!text) {
      return;
    }
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(text) as Record<string, unknown>;
    } catch {
      this.#failQueue(new ResponsesWebSocketTransportError('protocol', 'idle', 'WebSocket 帧不是合法 JSON'));
      return;
    }
    this.#queue.push(frame);
    // info 队列上限防御：积压超过硬上限视为协议异常，收敛连接避免无界内存增长
    if (this.#queue.length > this.#maxQueuedFrames) {
      this.#failQueue(
        new ResponsesWebSocketTransportError(
          'protocol',
          'idle',
          `WebSocket 帧队列超过上限 ${this.#maxQueuedFrames}`,
        ),
      );
      return;
    }
    this.#wakeWaiter();
  }

  /** 取下一帧（不超过给定超时） */
  async #nextFrame(timeoutMs: number, phase: ResponsesWebSocketErrorPhase): Promise<Record<string, unknown>> {
    while (this.#queue.length === 0) {
      if (this.#closedError) {
        throw this.#closedError;
      }
      const frame = await this.#awaitFrame(timeoutMs, phase);
      if (frame) {
        return frame;
      }
    }
    return this.#queue.shift() as Record<string, unknown>;
  }

  /** 等待一帧入队（超时返回 undefined） */
  async #awaitFrame(
    timeoutMs: number,
    phase: ResponsesWebSocketErrorPhase,
  ): Promise<Record<string, unknown> | undefined> {
    const { promise, resolve } = Promise.withResolvers<void>();
    const waiter: FrameWaiter = {
      resolve,
      timedOut: false,
      timer: setTimeout(() => {
        waiter.timedOut = true;
        if (this.#waiter === waiter) {
          this.#waiter = null;
        }
        resolve();
      }, timeoutMs),
    };
    this.#waiter = waiter;
    await promise;
    clearTimeout(waiter.timer);
    if (this.#queue.length === 0 && waiter.timedOut) {
      const reason = phase === 'first-event' ? 'WebSocket 首帧超时' : 'WebSocket 帧间空闲超时';
      throw new ResponsesWebSocketTransportError('timeout', phase, reason);
    }
    return this.#queue.shift();
  }

  /** 唤醒等待中的单消费者 */
  #wakeWaiter(): void {
    const waiter = this.#waiter;
    if (!waiter) {
      return;
    }
    this.#waiter = null;
    clearTimeout(waiter.timer);
    waiter.resolve();
  }

  /** 故障收敛：置错误、唤醒等待者、解绑并关闭 socket */
  #failQueue(error: ResponsesWebSocketTransportError): void {
    this.#queue = [];
    this.#retire(error);
  }

  /** 统一退役连接（幂等） */
  #retire(error: ResponsesWebSocketTransportError): void {
    if (this.#closedError) {
      return;
    }
    this.#closedError = error;
    const socket = this.#socket;
    this.#socket = null;
    this.#wakeWaiter();
    if (!socket) {
      return;
    }
    socket.onopen = null;
    socket.onmessage = null;
    try {
      socket.close(1000, error.reason);
    } catch {
      // info 物理关闭失败不影响本地已标记的退役状态
    }
  }
}
