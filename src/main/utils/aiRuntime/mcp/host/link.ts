// info 会话侧 MCP link：attach 到 host unit，用 MCP 2026-07-28 发请求
// info link 负责请求 id、超时、取消、进度转发与状态订阅；它不直接接触子进程
// info legacy 的 initialize 会话由 host 持有，link 不保存连接状态

import {
  decodeHostError,
  encodeJsonLine,
  isRecord,
  isRequestId,
  JsonLineDecoder,
  MCP_RESTART_METHOD,
  MCP_ROOTS_METHOD,
  MCP_STATUS_METHOD,
  type JsonRpcError,
  type McpEra,
  type McpHostAccess,
  type McpServerSpec,
  type McpTunnel,
  type McpUpstreamStatus,
} from './contract';
import { createMCPJsonRpcError, MCPTransportError } from './errors';
import type { McpRoot } from './peer';

// info 待响应请求
interface PendingCall {
  resolve(value: Record<string, unknown>): void;
  reject(error: Error): void;
  onProgress?: (progress: Record<string, unknown>) => void;
}

// info 单次请求选项
export interface McpLinkRequestOptions {
  signal?: AbortSignal;
  // info 请求 deadline（毫秒）；0 表示不设宿主侧 deadline
  deadlineMs?: number;
  onProgress?: (progress: Record<string, unknown>) => void;
}

// info 打开 link 的参数
export interface OpenMcpLinkOptions {
  host: McpHostAccess;
  spec: McpServerSpec;
  era: McpEra;
  name: string;
  // info legacy 单位归属；一个 manager 一个 id
  instance: string;
  idleMs: number;
  // info 默认请求 deadline
  deadlineMs?: number;
}

// info 会话侧 MCP link
export class McpLink {
  readonly #tunnel: McpTunnel;
  readonly #release: () => void;
  readonly #decoder = new JsonLineDecoder();
  readonly #pending = new Map<number, PendingCall>();
  readonly #statusListeners = new Set<(status: McpUpstreamStatus) => void>();
  readonly #notificationListeners = new Set<
    (method: string, params: Record<string, unknown>) => void
  >();
  #nextId = 0;
  #closed = false;
  #status: McpUpstreamStatus | undefined;
  readonly #deadlineMs: number;

  private constructor(
    tunnel: McpTunnel,
    release: () => void,
    deadlineMs: number,
  ) {
    this.#tunnel = tunnel;
    this.#release = release;
    this.#deadlineMs = deadlineMs;
    tunnel.start(
      (chunk) => {
        for (const line of this.#decoder.push(chunk)) this.#onLine(line);
      },
      () => this.#onClose(),
    );
  }

  // info 打开 link
  static async open(
    options: OpenMcpLinkOptions,
    signal?: AbortSignal,
  ): Promise<McpLink> {
    const attachment = await options.host.attach(
      {
        spec: options.spec,
        era: options.era,
        name: options.name,
        instance: options.instance,
        idleMs: options.idleMs,
      },
      signal,
    );
    return new McpLink(attachment.tunnel, attachment.release, options.deadlineMs ?? 0);
  }

  // info 最近一次状态
  get status(): McpUpstreamStatus | undefined {
    return this.#status;
  }

  // info 是否已关闭
  get closed(): boolean {
    return this.#closed;
  }

  // info 发送请求
  async request(
    method: string,
    params: Record<string, unknown> = {},
    options: McpLinkRequestOptions = {},
  ): Promise<Record<string, unknown>> {
    if (this.#closed) throw closedError();
    if (options.signal?.aborted) throw abortError(options.signal);
    const deadlineMs = options.deadlineMs ?? this.#deadlineMs;
    const id = ++this.#nextId;
    const deadline = deadlineMs > 0 ? AbortSignal.timeout(deadlineMs) : undefined;
    const signal = combineSignals(options.signal, deadline);
    const result = new Promise<Record<string, unknown>>((resolve, reject) => {
      const settle = (): void => {
        this.#pending.delete(id);
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = (): void => {
        settle();
        reject(abortError(signal as AbortSignal));
        // info 通知 host 取消上游请求；host 会中止对应 peer 请求
        if (!this.#closed) {
          this.#tunnel.send(
            encodeJsonLine({
              jsonrpc: '2.0',
              method: 'notifications/cancelled',
              params: { requestId: id, reason: 'Request cancelled by session' },
            }),
          );
        }
      };
      this.#pending.set(id, {
        resolve: (value) => {
          settle();
          resolve(value);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
        onProgress: options.onProgress,
      });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const written = this.#tunnel.send(encodeJsonLine({ jsonrpc: '2.0', id, method, params }));
    if (!written) {
      await this.#tunnel.drained();
      if (signal?.aborted) throw abortError(signal);
    }
    return result;
  }

  // info 发现 server（modern 或 legacy 适配）
  discover(options?: McpLinkRequestOptions): Promise<Record<string, unknown>> {
    return this.request('server/discover', {}, options);
  }

  // info 列工具
  listTools(
    params: Record<string, unknown> = {},
    options?: McpLinkRequestOptions,
  ): Promise<Record<string, unknown>> {
    return this.request('tools/list', params, options);
  }

  // info 调工具
  callTool(
    name: string,
    args: Record<string, unknown> = {},
    options?: McpLinkRequestOptions,
  ): Promise<Record<string, unknown>> {
    return this.request('tools/call', { name, arguments: args }, options);
  }

  // info 列资源
  listResources(options?: McpLinkRequestOptions): Promise<Record<string, unknown>> {
    return this.request('resources/list', {}, options);
  }

  // info 读资源
  readResource(uri: string, options?: McpLinkRequestOptions): Promise<Record<string, unknown>> {
    return this.request('resources/read', { uri }, options);
  }

  // info 列提示
  listPrompts(options?: McpLinkRequestOptions): Promise<Record<string, unknown>> {
    return this.request('prompts/list', {}, options);
  }

  // info 取提示
  getPrompt(
    name: string,
    args: Record<string, string> = {},
    options?: McpLinkRequestOptions,
  ): Promise<Record<string, unknown>> {
    return this.request('prompts/get', { name, arguments: args }, options);
  }

  // info 向 host 声明 roots（legacy server 的 roots/list 使用）
  setRoots(roots: McpRoot[]): void {
    if (this.#closed) return;
    this.#tunnel.send(
      encodeJsonLine({ jsonrpc: '2.0', method: MCP_ROOTS_METHOD, params: { roots } }),
    );
  }

  // info 手动重启上游并清空崩溃历史
  restart(): void {
    if (this.#closed) return;
    this.#tunnel.send(encodeJsonLine({ jsonrpc: '2.0', method: MCP_RESTART_METHOD }));
  }

  // info 订阅状态；注册时若已有状态立即回调
  onStatus(listener: (status: McpUpstreamStatus) => void): () => void {
    this.#statusListeners.add(listener);
    if (this.#status) listener(this.#status);
    return () => this.#statusListeners.delete(listener);
  }

  // info 订阅上游通知（列表变更等）
  onNotification(
    listener: (method: string, params: Record<string, unknown>) => void,
  ): () => void {
    this.#notificationListeners.add(listener);
    return () => this.#notificationListeners.delete(listener);
  }

  // info 关闭 link
  close(): void {
    if (this.#closed) return;
    this.#onClose();
    this.#tunnel.close();
    this.#release();
  }

  // info 处理一行
  #onLine(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!isRecord(message)) return;
    if (typeof message.method === 'string') {
      this.#onNotification(message.method, isRecord(message.params) ? message.params : {});
      return;
    }
    const id = message.id;
    if (!isRequestId(id) || typeof id !== 'number') return;
    const pending = this.#pending.get(id);
    if (!pending) return;
    this.#pending.delete(id);
    if (message.error === undefined) {
      pending.resolve(isRecord(message.result) ? message.result : {});
      return;
    }
    pending.reject(toRpcError(message.error));
  }

  // info 处理通知
  #onNotification(method: string, params: Record<string, unknown>): void {
    if (method === MCP_STATUS_METHOD) {
      const status = parseStatus(params);
      if (!status) return;
      this.#status = status;
      for (const listener of this.#statusListeners) listener(status);
      return;
    }
    if (method === 'notifications/progress') {
      const meta = isRecord(params._meta) ? params._meta : undefined;
      const token = meta?.progressToken;
      if (typeof token !== 'number') return;
      const pending = this.#pending.get(token);
      if (!pending?.onProgress) return;
      const { _meta: _ignored, ...progress } = params;
      pending.onProgress(progress);
      return;
    }
    for (const listener of this.#notificationListeners) listener(method, params);
  }

  // info 隧道关闭：失败所有 pending
  #onClose(): void {
    if (this.#closed) return;
    this.#closed = true;
    const error = closedError();
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
    this.#statusListeners.clear();
    this.#notificationListeners.clear();
  }
}

// info 会话关闭错误
function closedError(): MCPTransportError {
  return new MCPTransportError({
    transport: 'unknown',
    stage: 'connect',
    failure: 'closed',
    message: 'MCP link is closed',
    retryable: false,
  });
}

// info 中止错误：保留 DOMException 的 name（TimeoutError / AbortError）
function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error(
    typeof reason === 'object' && reason !== null && 'message' in reason
      ? String((reason as { message: unknown }).message)
      : 'Aborted',
  );
  if (typeof reason === 'object' && reason !== null && 'name' in reason) {
    error.name = String((reason as { name: unknown }).name);
  }
  return error;
}

// info 合并多个 signal（无则返回 undefined）
function combineSignals(...signals: (AbortSignal | undefined)[]): AbortSignal | undefined {
  const present = signals.filter((signal): signal is AbortSignal => signal !== undefined);
  if (present.length === 0) return undefined;
  if (present.length === 1) return present[0];
  return AbortSignal.any(present);
}

// info JSON-RPC 错误转 transport error
function toRpcError(value: unknown): MCPTransportError {
  if (!isRecord(value) || typeof value.code !== 'number' || typeof value.message !== 'string') {
    return new MCPTransportError({
      transport: 'unknown',
      stage: 'decode',
      failure: 'malformed_response',
      message: 'Malformed JSON-RPC error response',
      retryable: false,
    });
  }
  const rpc: JsonRpcError = { code: value.code, message: value.message, data: value.data };
  const host = decodeHostError(rpc);
  if (!host) return createMCPJsonRpcError('unknown', rpc);
  return new MCPTransportError({
    transport: host.transport,
    stage: host.stage,
    failure: host.failure,
    message: rpc.message,
    retryable: host.retryable,
    code: host.code,
    data: host.data,
    traceId: host.traceId,
    rpc,
  });
}

// info 校验状态载荷
function parseStatus(params: Record<string, unknown>): McpUpstreamStatus | undefined {
  if (params.era !== 'modern' && params.era !== 'legacy') return undefined;
  if (
    params.state !== 'idle' &&
    params.state !== 'starting' &&
    params.state !== 'running' &&
    params.state !== 'failed'
  ) {
    return undefined;
  }
  const status: McpUpstreamStatus = {
    era: params.era,
    state: params.state,
    links: typeof params.links === 'number' ? params.links : 0,
  };
  if (typeof params.pid === 'number') status.pid = params.pid;
  if (isRecord(params.exit)) {
    status.exit = {
      code: typeof params.exit.code === 'number' ? params.exit.code : undefined,
      signal: typeof params.exit.signal === 'number' ? params.exit.signal : undefined,
      stderr: typeof params.exit.stderr === 'string' ? params.exit.stderr : '',
    };
  }
  return status;
}
