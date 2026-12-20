// info Streamable HTTP 上游：modern 无会话、每次 POST 自成请求；legacy 持有 Mcp-Session-Id
// info modern 响应可为一个 JSON 或结束于响应的 SSE 流；subscriptions/listen 的流保持打开
// info 不在此刷新凭据：401/403 归为鉴权失败，由会话重新解析授权头后以新身份重连

import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout';

import { isRecord, isRequestId, type McpRemoteSpec, type McpUpstreamExit } from './contract';
import {
  abortReason,
  createMCPJsonRpcError,
  jsonRpcErrorOf,
  MCPTransportError,
  nonRetryableMCPTransportError,
} from './errors';
import type { McpPeerRequestOptions, McpUpstream } from './peer';
import { MCP_PROTOCOL_VERSION, MCPMeta } from './protocol';
import { createRemoteFetch } from './remoteFetch';
import {
  NAME_PARAM,
  abortError,
  deferred,
  encodeMcpHeaderValue,
  malformedResponse,
  missingResponse,
  notConnected,
  recordResult,
  remoteFailure,
  resultRecord,
  statusErrorOf,
  withProgressToken,
} from './remoteShared';
import { readSseEvents, type ReadSseOptions } from './sseParser';

// info 等待 legacy GET 监听建立的上限
const SSE_CONNECT_TIMEOUT_MS = 1000;
// info 会话 DELETE 的兜底上限
const SESSION_DELETE_TIMEOUT_MS = 5000;
// info 监听流无消息连续重连上限
const MAX_IDLE_SSE_RECONNECTS = 3;
// info 监听流默认重连退避（毫秒）
const DEFAULT_SSE_RETRY_MS = 3000;
// info 重连退避下限与上限
const MIN_LISTENER_RETRY_MS = 25;
const MAX_LISTENER_RETRY_MS = 30000;

// info SSE 续传状态：服务端分配的事件游标与重连退避
interface SseResumeState {
  lastEventId: string | null;
  retryMs: number;
}

// info 可取消的等待：到点 resolve，signal 取消时以取消原因 reject
function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

// info Streamable HTTP 的两种代际
export type HttpUpstreamMode = 'modern' | 'legacy';

// info GET 监听响应判定入参
export interface SseListenerResponseShape {
  ok: boolean;
  hasBody: boolean;
  contentType: string;
}

// info GET 监听响应判定结果：listen 建立监听，drop 仅丢弃监听器
export type SseListenerOutcome = 'listen' | 'drop';

// info 只有成功、有 body 且为事件流的 GET 才建立监听；会话可用性不由此决定
export function resolveSseListenerOutcome(input: SseListenerResponseShape): SseListenerOutcome {
  if (!input.ok || !input.hasBody) return 'drop';
  return input.contentType.includes('text/event-stream') ? 'listen' : 'drop';
}

// info 一个可用 fetch 的 POST/GET/DELETE 形状
interface HttpInit {
  method: 'GET' | 'POST' | 'DELETE';
  body?: string;
  signal?: AbortSignal;
}

// info 一个远程 Streamable HTTP 上游
export class HttpUpstream implements McpUpstream {
  readonly #spec: McpRemoteSpec;
  readonly #mode: HttpUpstreamMode;
  readonly #fetch: ReturnType<typeof createRemoteFetch>;
  readonly #progress = new Map<string | number, (progress: Record<string, unknown>) => void>();
  readonly #drains = new Set<Promise<void>>();
  #lifecycle = new AbortController();
  #closePromise: Promise<void> | undefined;
  #sseConnection: AbortController | undefined;
  #sessionId: string | undefined;
  #protocolVersion: string | undefined;
  #lastId = 0;
  #connected = false;
  #exitSettled = false;
  // info 最近一次 keep-alive 注释行到达时刻（毫秒；无注释为 undefined）
  #lastPingAt: number | undefined;
  readonly #exitPromise: Promise<McpUpstreamExit>;
  #resolveExit: (exit: McpUpstreamExit) => void = () => undefined;

  // info legacy server 请求（ping / roots/list）
  onRequest?: (method: string, params: unknown) => Promise<unknown>;
  // info 非 progress 通知
  onNotification?: (method: string, params: unknown) => void;

  constructor(spec: McpRemoteSpec, mode: HttpUpstreamMode) {
    this.#spec = spec;
    this.#mode = mode;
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

  // info 标记可用；HTTP 无长连接，首个请求证明可达
  async connect(): Promise<void> {
    if (this.#connected) return;
    if (this.#closePromise) await this.#closePromise;
    if (this.#lifecycle.signal.aborted) this.#lifecycle = new AbortController();
    this.#closePromise = undefined;
    this.#connected = true;
  }

  // info legacy：协商出的协议版本用于后续请求回显
  setProtocolVersion(version: string): void {
    if (this.#mode === 'legacy') this.#protocolVersion = version;
  }

  // info 发送请求
  request(
    method: string,
    params: Record<string, unknown> = {},
    options: McpPeerRequestOptions = {},
  ): Promise<Record<string, unknown>> {
    return this.#runRequest(method, params, options);
  }

  // info 执行一次请求
  async #runRequest(
    method: string,
    params: Record<string, unknown>,
    options: McpPeerRequestOptions,
  ): Promise<Record<string, unknown>> {
    if (!this.#connected) throw notConnected();
    const id = this.#nextId();
    options.onRequestId?.(id);
    if (options.onProgress) this.#progress.set(id, options.onProgress);
    const payload = options.onProgress ? withProgressToken(params, id) : params;
    const signal = this.#operationSignal(options.signal);
    let stage: 'send' | 'receive' | 'decode' = 'send';
    let accepted = false;
    try {
      const response = await this.#send(
        { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id, method, params: payload }), signal },
        this.#postHeaders(method, payload),
      );
      stage = 'receive';
      if (this.#mode === 'legacy') {
        const session = response.headers.get('Mcp-Session-Id');
        if (session) this.#sessionId = session;
      }
      if (!response.ok) throw await statusErrorOf(response, this.#mode);
      accepted = true;
      const contentType = response.headers.get('Content-Type') ?? '';
      if (contentType.includes('text/event-stream')) {
        return this.#mode === 'legacy'
          ? await this.#readLegacyStream(response, id, signal)
          : await this.#readModernStream(response, id, signal);
      }
      stage = 'decode';
      return resultRecord(await response.json(), id);
    } catch (error) {
      if (signal.aborted) throw abortError(signal);
      const failure = remoteFailure(error, stage);
      const lost = failure.failure === 'reset' || failure.failure === 'eof';
      throw accepted || lost ? nonRetryableMCPTransportError(failure) : failure;
    } finally {
      this.#progress.delete(id);
    }
  }

  // info 发送通知
  async notify(method: string, params: Record<string, unknown> = {}): Promise<void> {
    if (!this.#connected) throw notConnected();
    const bound = this.#bound();
    try {
      const response = await this.#send(
        { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method, params }), signal: bound.signal },
        this.#postHeaders(method, params),
      );
      if (!response.ok) throw await statusErrorOf(response, this.#mode);
      const contentType = response.headers.get('Content-Type') ?? '';
      if (this.#mode === 'legacy' && contentType.includes('text/event-stream') && response.body) {
        this.#drainInBackground(response.body);
      } else {
        await response.body?.cancel().catch(() => undefined);
      }
    } catch (error) {
      if (this.#lifecycle.signal.aborted) throw abortError(this.#lifecycle.signal);
      if (bound.expired()) {
        throw new MCPTransportError({
          transport: 'http',
          stage: 'send',
          failure: 'timeout',
          message: `Notify timeout after ${this.#spec.timeoutMs}ms`,
          retryable: false,
          cause: error,
        });
      }
      throw remoteFailure(error, 'send');
    } finally {
      bound.lift();
    }
  }

  // info SSE 读取选项：统一记录 keep-alive 注释为连接心跳
  #sseOptions(extra?: ReadSseOptions): ReadSseOptions {
    return {
      ...extra,
      onComment: () => {
        this.#lastPingAt = Date.now();
      },
    };
  }

  // info modern：读取 POST 的 SSE 应答；listen 流保持到取消
  async #readModernStream(    response: Response,
    expectedId: string | number,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const body = response.body;
    if (!body) throw malformedResponse('SSE response did not include a body');
    try {
      for await (const event of readSseEvents(body, signal, this.#sseOptions())) {
        if (event.data === '') continue;
        let raw: unknown;
        try {
          raw = JSON.parse(event.data);
        } catch {
          throw malformedResponse('SSE message contained non-JSON data');
        }
        for (const message of Array.isArray(raw) ? raw : [raw]) {
          if (!isRecord(message)) continue;
          if (typeof message.method === 'string' || message.id !== expectedId) {
            this.#dispatchMessage(message);
            continue;
          }
          if (message.error === undefined) return recordResult(message.result);
          const rpc = jsonRpcErrorOf(message.error);
          if (!rpc) throw malformedResponse('Malformed JSON-RPC error response');
          throw createMCPJsonRpcError('http', rpc);
        }
      }
    } finally {
      await body.cancel().catch(() => undefined);
    }
    signal.throwIfAborted();
    throw missingResponse(expectedId);
  }

  // info legacy：读取 POST 的 SSE 应答；响应后继续后台排空以接收后续通知
  #readLegacyStream(
    response: Response,
    expectedId: string | number,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const body = response.body;
    if (!body) return Promise.reject(malformedResponse('SSE response did not include a body'));
    const pending = deferred<Record<string, unknown>>();
    void pending.promise.catch(() => undefined);
    let captured = false;
    const task = (async () => {
      try {
        for await (const event of readSseEvents(body, signal, this.#sseOptions())) {
          if (event.data === '') continue;
          let raw: unknown;
          try {
            raw = JSON.parse(event.data);
          } catch {
            if (!captured) throw malformedResponse('SSE message contained non-JSON data');
            continue;
          }
          for (const message of Array.isArray(raw) ? raw : [raw]) {
            if (!isRecord(message)) continue;
            if (!captured && message.id === expectedId && typeof message.method !== 'string') {
              captured = true;
              this.#progress.delete(expectedId);
              if (message.error === undefined) pending.resolve(recordResult(message.result));
              else {
                const rpc = jsonRpcErrorOf(message.error);
                pending.reject(
                  rpc ? createMCPJsonRpcError('http', rpc) : malformedResponse('Malformed JSON-RPC error response'),
                );
              }
              continue;
            }
            if (this.#connected) this.#dispatchMessage(message);
          }
        }
        if (!captured) pending.reject(missingResponse(expectedId));
      } catch (error) {
        if (!captured) pending.reject(signal.aborted ? abortError(signal) : remoteFailure(error, 'receive'));
      } finally {
        await body.cancel().catch(() => undefined);
      }
    })();
    this.#trackDrain(task);
    return pending.promise;
  }

  // info legacy：建立可选 GET 监听，接收请求之外的服务器消息
  async startSSEListener(signal?: AbortSignal): Promise<void> {
    if (this.#mode !== 'legacy' || !this.#connected || this.#sseConnection || signal?.aborted) return;
    const connection = new AbortController();
    this.#sseConnection = connection;
    const generated: Record<string, string> = { Accept: 'text/event-stream' };
    if (this.#sessionId) generated['Mcp-Session-Id'] = this.#sessionId;
    const request = this.#send({ method: 'GET', signal: this.#operationSignal(connection.signal) }, generated);
    const startup = deferred<null>();
    const timeoutMs =
      this.#spec.timeoutMs > 0 ? Math.max(1, Math.min(SSE_CONNECT_TIMEOUT_MS, Math.floor(this.#spec.timeoutMs / 4))) : 0;
    const timer = timeoutMs > 0 ? setTimeout(() => startup.resolve(null), timeoutMs) : undefined;
    let response: Response | null;
    try {
      response = await Promise.race([request, startup.promise]);
    } catch {
      if (this.#sseConnection === connection) this.#sseConnection = undefined;
      // info GET 监听建立失败不阻塞会话；后续 POST 仍可正常使用
      return;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (response === null) {
      void request.then((late) => this.#readListener(late, connection)).catch(() => undefined);
      return;
    }
    this.#readListener(response, connection);
  }

  // info 后台读取 GET 监听；监听建立失败或流自然结束都只丢弃监听器
  // info 会话丢失以上一次携带 session id 的 POST 收到 404 为准，避免服务端滚动重启误判断线
  #readListener(response: Response, connection: AbortController): void {
    const body = response.body;
    const outcome = resolveSseListenerOutcome({
      ok: response.ok,
      hasBody: body !== null,
      contentType: response.headers.get('Content-Type') ?? '',
    });
    if (outcome === 'drop' || !body) {
      void body?.cancel().catch(() => undefined);
      if (this.#sseConnection === connection) this.#sseConnection = undefined;
      return;
    }
    const task = this.#listenLoop(body, connection).finally(() => {
      if (this.#sseConnection === connection) this.#sseConnection = undefined;
    });
    this.#trackDrain(task);
  }

  // info 监听循环：流结束不等于会话结束；有游标续传、否则新开，退避与无消息重连上限
  // info 任一有 id 或 data 的事件证明流仍活跃并重置重连预算，裸 retry 不算
  async #listenLoop(initialBody: ReadableStream<Uint8Array>, connection: AbortController): Promise<void> {
    const signal = this.#operationSignal(connection.signal);
    const resume: SseResumeState = { lastEventId: null, retryMs: DEFAULT_SSE_RETRY_MS };
    let body: ReadableStream<Uint8Array> | null = initialBody;
    let idleReconnects = 0;
    while (this.#connected && !signal.aborted) {
      try {
        // info 需要感知仅携带 id/retry 的空 data 事件以续传并采用服务端退避
        for await (const event of readSseEvents(body, signal, this.#sseOptions({ emitMetadataOnly: true }))) {
          if (event.id !== undefined || event.data !== '') idleReconnects = 0;
          if (event.id !== undefined) resume.lastEventId = event.id === '' ? null : event.id;
          if (event.retry !== undefined) resume.retryMs = event.retry;
          if (event.data === '') continue;
          if (!this.#connected) return;
          try {
            this.#dispatchMessage(JSON.parse(event.data));
          } catch {
            // info 忽略坏事件，保持监听
          }
        }
      } catch {
        // info 关闭或流错误：进入重连，由重连预算结算
        if (signal.aborted) return;
      }
      body = null;
      while (this.#connected && !signal.aborted && idleReconnects < MAX_IDLE_SSE_RECONNECTS) {
        idleReconnects += 1;
        try {
          body = await this.#reopenListener(resume, signal);
          // info 端点不再提供 GET 监听时彻底停止
          if (body === null) return;
          break;
        } catch {
          if (signal.aborted) return;
        }
      }
      if (body === null) return;
    }
    await body?.cancel().catch(() => undefined);
  }

  // info 重连 GET 监听：有游标带 Last-Event-ID 续传，否则新开；5xx 视为暂时故障继续重连
  async #reopenListener(
    resume: SseResumeState,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array> | null> {
    const retryMs = Math.max(MIN_LISTENER_RETRY_MS, Math.min(MAX_LISTENER_RETRY_MS, resume.retryMs));
    await sleepAbortable(retryMs, signal);
    const connectMs =
      this.#spec.timeoutMs > 0
        ? Math.max(1, Math.min(SSE_CONNECT_TIMEOUT_MS, Math.floor(this.#spec.timeoutMs / 4)))
        : 0;
    const connectDeadline = deadline(signal, connectMs, 'MCP_SSE_CONNECT_TIMEOUT');
    try {
      const generated: Record<string, string> = { Accept: 'text/event-stream' };
      if (resume.lastEventId !== null) generated['Last-Event-ID'] = resume.lastEventId;
      if (this.#sessionId) generated['Mcp-Session-Id'] = this.#sessionId;
      const response = await this.#send(
        { method: 'GET', signal: connectDeadline.signal },
        generated,
      );
      if (response.ok && response.body && (response.headers.get('Content-Type') ?? '').includes('text/event-stream')) {
        return response.body;
      }
      await response.body?.cancel().catch(() => undefined);
      if (response.status >= 500) throw new Error(`HTTP ${response.status} reopening MCP SSE listener`);
      // info 4xx 表示端点不再提供监听（含会话已失效），由下一次 POST 404 暴露会话生死
      return null;
    } finally {
      connectDeadline[Symbol.dispose]();
    }
  }

  // info 分发一条非响应消息
  #dispatchMessage(message: unknown): void {
    if (Array.isArray(message)) {
      for (const entry of message) this.#dispatchMessage(entry);
      return;
    }
    if (!isRecord(message) || typeof message.method !== 'string') return;
    const id = message.id;
    if (isRequestId(id)) {
      if (this.#mode === 'legacy') void this.#answer(id, message.method, message.params);
      return;
    }
    if (this.#routeProgress(message.params)) return;
    try {
      this.onNotification?.(message.method, message.params);
    } catch {
      // info 通知处理失败不影响传输
    }
  }

  // info progress 通知按 token 路由到请求
  #routeProgress(params: unknown): boolean {
    if (!isRecord(params)) return false;
    const meta = isRecord(params._meta) ? params._meta : undefined;
    const token = params.progressToken ?? meta?.progressToken;
    if (!isRequestId(token)) return false;
    const callback = this.#progress.get(token);
    if (!callback) return false;
    const { progressToken: _ignored, ...rest } = params;
    callback(rest);
    return true;
  }

  // info 回答 legacy server 请求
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
    const bound = this.#bound();
    try {
      const delivered = await this.#send(
        { method: 'POST', body: JSON.stringify(response), signal: bound.signal },
        this.#postHeaders(undefined, {}),
      );
      await delivered.body?.cancel().catch(() => undefined);
    } catch {
      // info 尽力而为
    } finally {
      bound.lift();
    }
  }

  // info 关闭上游
  close(): Promise<void> {
    this.#closePromise ??= this.#closeTransport();
    return this.#closePromise;
  }

  // info 中止在途请求、结束 legacy 会话并结算退出
  async #closeTransport(): Promise<void> {
    this.#connected = false;
    const reason = new Error('MCP HTTP transport closed');
    this.#lifecycle.abort(reason);
    this.#sseConnection?.abort(reason);
    this.#sseConnection = undefined;
    await Promise.allSettled([...this.#drains]);
    if (this.#mode === 'legacy' && this.#sessionId) {
      try {
        const response = await this.#send(
          {
            method: 'DELETE',
            signal: AbortSignal.timeout(
              this.#spec.timeoutMs > 0 ? this.#spec.timeoutMs : SESSION_DELETE_TIMEOUT_MS,
            ),
          },
          { 'Mcp-Session-Id': this.#sessionId },
        );
        await response.body?.cancel().catch(() => undefined);
      } catch {
        // info 会话注销尽力而为
      }
      this.#sessionId = undefined;
    }
    this.#settleExit();
  }

  // info 结算退出（幂等）
  #settleExit(): void {
    if (this.#exitSettled) return;
    this.#exitSettled = true;
    this.#resolveExit({ stderr: '' });
  }

  // info POST 头：现代模式携带协议版本与方法名
  #postHeaders(method: string | undefined, params: Record<string, unknown>): Record<string, string> {
    const standard: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (this.#mode === 'legacy' || method === undefined) {
      if (this.#sessionId) standard['Mcp-Session-Id'] = this.#sessionId;
      return standard;
    }
    const meta = isRecord(params._meta) ? params._meta : undefined;
    const version = meta?.[MCPMeta.protocolVersion];
    if (this.#protocolVersion) standard['MCP-Protocol-Version'] = this.#protocolVersion;
    else standard['MCP-Protocol-Version'] = typeof version === 'string' ? version : MCP_PROTOCOL_VERSION;
    standard['Mcp-Method'] = method;
    const nameParam = Object.hasOwn(NAME_PARAM, method) ? params[NAME_PARAM[method]] : undefined;
    if (typeof nameParam === 'string') standard['Mcp-Name'] = encodeMcpHeaderValue(nameParam);
    return standard;
  }

  // info 发送一次 HTTP 请求
  #send(init: HttpInit, generated: Record<string, string>): Promise<Response> {
    return this.#fetch(this.#spec.url, { ...init, headers: generated });
  }

  // info 合并调用方取消与生命周期取消
  #operationSignal(signal?: AbortSignal): AbortSignal {
    return signal ? AbortSignal.any([signal, this.#lifecycle.signal]) : this.#lifecycle.signal;
  }

  // info 无调用方 signal 的步骤用 spec 超时兜底
  #bound(): { signal: AbortSignal; expired(): boolean; lift(): void } {
    const timeoutMs = this.#spec.timeoutMs;
    if (timeoutMs <= 0) return { signal: this.#lifecycle.signal, expired: () => false, lift: () => undefined };
    const operationDeadline = deadline(this.#lifecycle.signal, timeoutMs, 'MCP_OPERATION_TIMEOUT');
    return {
      signal: operationDeadline.signal,
      expired: () => timeoutOf(operationDeadline.signal, 'MCP_OPERATION_TIMEOUT') !== undefined,
      lift: () => operationDeadline[Symbol.dispose](),
    };
  }

  // info 分配请求 id
  #nextId(): string | number {
    this.#lastId += 1;
    return this.#spec.requestIdFormat === 'string' ? `${process.pid}-${this.#lastId}` : this.#lastId;
  }

  // info 后台排空 SSE 流
  #drainInBackground(body: ReadableStream<Uint8Array>): void {
    const task = (async () => {
      try {
        for await (const event of readSseEvents(body, this.#lifecycle.signal, this.#sseOptions())) {
          if (event.data === '' || event.data === '[DONE]') continue;
          try {
            this.#dispatchMessage(JSON.parse(event.data));
          } catch {
            // info 忽略坏事件
          }
        }
      } catch {
        // info 关闭或坏流
      }
    })();
    this.#trackDrain(task);
  }

  // info 跟踪后台任务，关闭时等待
  #trackDrain(task: Promise<void>): void {
    this.#drains.add(task);
    void task.finally(() => this.#drains.delete(task));
  }
}
