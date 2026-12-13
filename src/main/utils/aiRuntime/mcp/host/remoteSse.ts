// info 旧版 HTTP+SSE 上游（2024-11-05）：一条 GET 流承载全部服务器消息
// info 客户端把请求 POST 到 GET 流声明的 endpoint，响应经 GET 流返回
// info 仅 handshake-era 使用；modern 代际请配置为 http

import { isRecord, isRequestId, type McpRemoteSpec, type McpUpstreamExit } from './contract';
import {
  createMCPJsonRpcError,
  jsonRpcErrorOf,
  MCPTransportError,
  nonRetryableMCPTransportError,
} from './errors';
import type { McpPeerRequestOptions, McpUpstream } from './peer';
import { createRemoteFetch } from './remoteFetch';
import {
  abortError,
  closedError,
  deferred,
  malformedResponse,
  notConnected,
  recordResult,
  remoteFailure,
  statusErrorOf,
  withProgressToken,
} from './remoteShared';
import { readSseEvents } from './sseParser';

// info 一个待响应请求
interface PendingRequest {
  resolve(value: Record<string, unknown>): void;
  reject(error: unknown): void;
  onProgress?: (progress: Record<string, unknown>) => void;
}

// info 一个旧版 HTTP+SSE 上游
export class SseUpstream implements McpUpstream {
  readonly #spec: McpRemoteSpec;
  readonly #fetch: ReturnType<typeof createRemoteFetch>;
  readonly #pending = new Map<string | number, PendingRequest>();
  #lifecycle = new AbortController();
  #sseConnection: AbortController | undefined;
  #endpointUrl: string | undefined;
  #closePromise: Promise<void> | undefined;
  #lastId = 0;
  #connected = false;
  #closing = false;
  #exitSettled = false;
  // info 最近一次 keep-alive 注释行到达时刻（毫秒；无注释为 undefined）
  #lastPingAt: number | undefined;
  readonly #exitPromise: Promise<McpUpstreamExit>;
  #resolveExit: (exit: McpUpstreamExit) => void = () => undefined;

  // info legacy server 请求（ping / roots/list）
  onRequest?: (method: string, params: unknown) => Promise<unknown>;
  // info 非 progress 通知
  onNotification?: (method: string, params: unknown) => void;

  constructor(spec: McpRemoteSpec) {
    this.#spec = spec;
    this.#fetch = createRemoteFetch(spec);
    this.#exitPromise = new Promise((resolve) => {
      this.#resolveExit = resolve;
    });
  }

  // info 是否可用
  get connected(): boolean {
    return this.#connected;
  }

  // info 远程上游没有 pid
  get pid(): number | undefined {
    return undefined;
  }

  // info 最近一次连接心跳时刻（SSE keep-alive 注释）
  get lastPingAt(): number | undefined {
    return this.#lastPingAt;
  }

  // info 上游消失
  get exited(): Promise<McpUpstreamExit> {
    return this.#exitPromise;
  }

  // info 建立 GET 流并等待 endpoint 事件
  async connect(signal?: AbortSignal): Promise<void> {
    if (this.#connected || this.#sseConnection) return;
    signal?.throwIfAborted();
    if (this.#lifecycle.signal.aborted) this.#lifecycle = new AbortController();
    const connection = new AbortController();
    this.#sseConnection = connection;
    const onAbort = (): void => connection.abort(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const timeoutMs = this.#spec.timeoutMs;
    let timedOut = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            connection.abort();
          }, timeoutMs)
        : undefined;
    const endpointReady = deferred<void>();
    void endpointReady.promise.catch(() => undefined);
    const streamSignal = this.#operationSignal(connection.signal);
    try {
      const response = await this.#fetch(this.#spec.url, {
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
        signal: streamSignal,
      });
      if (!response.ok) throw await statusErrorOf(response, 'legacy');
      if (!response.body) throw malformedResponse('Legacy SSE response did not include a body');
      void this.#readStream(response.body, streamSignal, endpointReady).finally(() => {
        const wasConnected = this.#connected;
        this.#connected = false;
        if (this.#sseConnection === connection) this.#sseConnection = undefined;
        this.#rejectPending(closedError('Transport closed: legacy SSE stream closed'));
        if (wasConnected && !this.#closing) this.#settleExit();
      });
      await endpointReady.promise;
    } catch (error) {
      if (this.#sseConnection === connection) this.#sseConnection = undefined;
      connection.abort();
      if (timedOut) {
        throw new MCPTransportError({
          transport: 'http',
          stage: 'connect',
          failure: 'timeout',
          message: `Legacy SSE endpoint timeout after ${timeoutMs}ms`,
          retryable: false,
          cause: error,
        });
      }
      if (signal?.aborted) throw abortError(signal);
      throw remoteFailure(error, 'connect');
    } finally {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  // info 读取 GET 流：endpoint 事件确认可用，其余消息分发
  async #readStream(
    body: ReadableStream<Uint8Array>,
    signal: AbortSignal,
    endpointReady: { resolve(): void; reject(error: unknown): void },
  ): Promise<void> {
    let received = false;
    try {
      // info keep-alive 注释行按连接心跳记录，供状态面展示存活
      for await (const event of readSseEvents(body, signal, {
        onComment: () => {
          this.#lastPingAt = Date.now();
        },
      })) {
        if (event.event === 'endpoint') {
          if (this.#endpointUrl) continue;
          const endpoint = new URL(event.data, this.#spec.url);
          if (endpoint.origin !== new URL(this.#spec.url).origin) {
            throw new Error(`Legacy SSE endpoint origin mismatch: ${endpoint.origin}`);
          }
          this.#endpointUrl = endpoint.href;
          this.#connected = true;
          received = true;
          endpointReady.resolve();
          continue;
        }
        if (event.data === '' || event.data === '[DONE]') continue;
        let raw: unknown;
        try {
          raw = JSON.parse(event.data);
        } catch {
          throw malformedResponse('Legacy SSE message contained non-JSON data');
        }
        for (const message of Array.isArray(raw) ? raw : [raw]) this.#dispatch(message);
      }
      if (!received) endpointReady.reject(new Error('Legacy SSE endpoint event not received'));
    } catch (error) {
      if (!received) endpointReady.reject(error);
      else this.#rejectPending(remoteFailure(error, 'receive'));
    }
  }

  // info 分发一条消息
  #dispatch(message: unknown): void {
    if (!isRecord(message)) return;
    const id = isRequestId(message.id) ? message.id : undefined;
    if (typeof message.method === 'string') {
      if (id !== undefined) {
        void this.#answer(id, message.method, message.params);
        return;
      }
      if (this.#routeProgress(message.params)) return;
      try {
        this.onNotification?.(message.method, message.params);
      } catch {
        // info 通知处理失败不影响传输
      }
      return;
    }
    if (id === undefined) return;
    const pending = this.#pending.get(id);
    if (!pending) return;
    this.#pending.delete(id);
    if (message.error === undefined) {
      pending.resolve(recordResult(message.result));
      return;
    }
    const rpc = jsonRpcErrorOf(message.error);
    pending.reject(rpc ? createMCPJsonRpcError('http', rpc) : malformedResponse('Malformed JSON-RPC error response'));
  }

  // info progress 通知按 token 路由到请求
  #routeProgress(params: unknown): boolean {
    if (!isRecord(params)) return false;
    const meta = isRecord(params._meta) ? params._meta : undefined;
    const token = params.progressToken ?? meta?.progressToken;
    if (!isRequestId(token)) return false;
    const pending = this.#pending.get(token);
    if (!pending?.onProgress) return false;
    const { progressToken: _ignored, ...rest } = params;
    pending.onProgress(rest);
    return true;
  }

  // info 发送请求
  async request(
    method: string,
    params: Record<string, unknown> = {},
    options: McpPeerRequestOptions = {},
  ): Promise<Record<string, unknown>> {
    if (!this.#connected || !this.#endpointUrl) throw notConnected();
    if (options.signal?.aborted) throw abortError(options.signal);
    const id = this.#nextId();
    options.onRequestId?.(id);
    const signal = this.#operationSignal(options.signal);
    const pending = deferred<Record<string, unknown>>();
    void pending.promise.catch(() => undefined);
    this.#pending.set(id, { resolve: pending.resolve, reject: pending.reject, onProgress: options.onProgress });
    const onAbort = (): void => {
      if (this.#pending.delete(id)) pending.reject(abortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    let posted = false;
    try {
      const response = await this.#post(
        {
          jsonrpc: '2.0',
          id,
          method,
          params: options.onProgress ? withProgressToken(params, id) : params,
        },
        signal,
      );
      if (!response.ok) throw await statusErrorOf(response, 'legacy');
      posted = true;
      await response.body?.cancel().catch(() => undefined);
      return await pending.promise;
    } catch (error) {
      this.#pending.delete(id);
      if (signal.aborted) throw abortError(signal);
      const failure = remoteFailure(error, posted ? 'receive' : 'send');
      const lost = failure.failure === 'reset' || failure.failure === 'eof';
      throw posted || lost ? nonRetryableMCPTransportError(failure) : failure;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  // info 发送通知
  async notify(method: string, params: Record<string, unknown> = {}): Promise<void> {
    if (!this.#connected || !this.#endpointUrl) throw notConnected();
    const timeoutMs = this.#spec.timeoutMs;
    const signal =
      timeoutMs > 0
        ? AbortSignal.any([this.#lifecycle.signal, AbortSignal.timeout(timeoutMs)])
        : this.#lifecycle.signal;
    try {
      const response = await this.#post({ jsonrpc: '2.0', method, params }, signal);
      if (!response.ok) throw await statusErrorOf(response, 'legacy');
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      if (this.#lifecycle.signal.aborted) throw abortError(this.#lifecycle.signal);
      if (signal.aborted) {
        throw new MCPTransportError({
          transport: 'http',
          stage: 'send',
          failure: 'timeout',
          message: `Notify timeout after ${timeoutMs}ms`,
          retryable: false,
          cause: error,
        });
      }
      throw remoteFailure(error, 'send');
    }
  }

  // info POST 到 endpoint
  #post(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    const endpoint = this.#endpointUrl;
    if (!endpoint) return Promise.reject(notConnected());
    return this.#fetch(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      signal,
    });
  }

  // info 回答 server 请求
  async #answer(id: string | number, method: string, params: unknown): Promise<void> {
    let response: Record<string, unknown>;
    try {
      if (!this.onRequest) throw Object.assign(new Error('Method not found'), { code: -32601 });
      response = { jsonrpc: '2.0', id, result: (await this.onRequest(method, params)) ?? {} };
    } catch (error) {
      response = {
        jsonrpc: '2.0',
        id,
        error: {
          code: isRecord(error) && typeof error.code === 'number' ? error.code : -32601,
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
    if (!this.#connected) return;
    try {
      const delivered = await this.#post(response, this.#lifecycle.signal);
      await delivered.body?.cancel().catch(() => undefined);
    } catch {
      // info 尽力而为
    }
  }

  // info 关闭上游
  close(): Promise<void> {
    this.#closePromise ??= this.#closeTransport();
    return this.#closePromise;
  }

  // info 中止流与在途 POST，拒绝待响应请求
  async #closeTransport(): Promise<void> {
    this.#closing = true;
    this.#connected = false;
    this.#endpointUrl = undefined;
    const reason = new Error('MCP legacy SSE transport closed');
    this.#lifecycle.abort(reason);
    this.#sseConnection?.abort(reason);
    this.#sseConnection = undefined;
    this.#rejectPending(closedError('Transport closed: legacy SSE transport closed'));
    this.#settleExit();
  }

  // info 结算退出（幂等）
  #settleExit(): void {
    if (this.#exitSettled) return;
    this.#exitSettled = true;
    this.#resolveExit({ stderr: '' });
  }

  // info 拒绝全部待响应请求
  #rejectPending(error: unknown): void {
    const pending = [...this.#pending.values()];
    this.#pending.clear();
    for (const entry of pending) entry.reject(error);
  }

  // info 合并调用方取消与生命周期取消
  #operationSignal(signal?: AbortSignal): AbortSignal {
    return signal ? AbortSignal.any([signal, this.#lifecycle.signal]) : this.#lifecycle.signal;
  }

  // info 分配请求 id
  #nextId(): string | number {
    this.#lastId += 1;
    return this.#spec.requestIdFormat === 'string' ? `${process.pid}-${this.#lastId}` : this.#lastId;
  }
}
