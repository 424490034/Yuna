// info 一个 MCP host unit：所有 attach 到同一上游的会话
// info endpoint 对每个 link 是 MCP 2026-07-28 server，对一个 McpPeer 是 client
// info 职责：多会话复用、共享 store 缓存、惰性启动、崩溃保护、空闲停止
// info era 只影响两处：legacy 由 peer 适配；legacy 上游可能持有会话状态

import { deadline } from '@deepseek-ai/dsh-timeout';

import {
  encodeHostError,
  encodeJsonLine,
  isRecord,
  isRequestId,
  JsonLineDecoder,
  MCP_NO_STORE,
  MCP_RESTART_METHOD,
  MCP_ROOTS_METHOD,
  MCP_STALE_OK,
  MCP_STATUS_METHOD,
  OmpMeta,
  type JsonRpcError,
  type McpEra,
  type McpServerSpec,
  type McpTunnel,
  type McpUpstreamExit,
  type McpUpstreamStatus,
  type McpHostErrorData,
  mcpIdentity,
  mcpPublicIdentity,
} from './contract';
import { MCPTransportError, normalizeMCPTransportError } from './errors';
import type { McpPeer, McpPeerDeps, McpPeerSubscription, McpRoot, McpUpstreams } from './peer';
import {
  cacheParamsKey,
  isFresh,
  type McpCacheEntry,
  type McpStore,
} from './store';
import {
  clientCapabilitiesKeyOf,
  hasElicitationCapability,
  isCacheableMethod,
  LIST_CHANGES,
  MCP_NOTIFICATION,
  MCPErrorCode,
  requestMeta,
} from './protocol';

// info 默认崩溃保护参数
const DEFAULT_CRASH_LIMIT = 5;
const DEFAULT_CRASH_WINDOW_MS = 30000;
const DEFAULT_CRASH_REFUSAL_MS = 30000;
// info 请求丢失上游时等待退出信息的时长
const EXIT_WAIT_MS = 1000;

// info endpoint 构造参数
export interface McpEndpointOptions {
  unitId: string;
  spec: McpServerSpec;
  era: McpEra;
  name: string;
  idleMs: number;
  store: McpStore;
  upstreams: McpUpstreams;
  deps: McpPeerDeps;
  // info 状态或 link 数变化
  changed?: () => void;
  // info 崩溃保护参数（测试可注入更短窗口）
  crashLimit?: number;
  crashWindowMs?: number;
  crashRefusalMs?: number;
}

// info 一个 flight：同一可缓存请求只打一次上游
interface Flight {
  promise: Promise<Record<string, unknown>>;
  controller: AbortController;
}

// info 一个 attach 的会话
class Link {
  readonly tunnel: McpTunnel;
  readonly decoder = new JsonLineDecoder();
  // info 本 link 发出的请求，按本 link 的 id 索引
  readonly requests = new Map<string | number, AbortController>();
  roots: McpRoot[] = [];
  closed = false;
  #queue: string[] = [];
  #blocked = false;

  constructor(tunnel: McpTunnel) {
    this.tunnel = tunnel;
  }

  // info 发送消息；隧道拥塞时排队
  send(message: unknown): void {
    if (this.closed) return;
    const line = encodeJsonLine(message);
    if (this.#blocked) {
      this.#queue.push(line);
      return;
    }
    try {
      if (this.tunnel.send(line)) return;
    } catch {
      // info 写失败按关闭处理
      this.close();
      return;
    }
    this.#blocked = true;
    void this.tunnel.drained().then(() => {
      this.#blocked = false;
      const pending = this.#queue.splice(0);
      for (const item of pending) this.send(item);
    });
  }

  // info 关闭 link：中止所有请求并关闭隧道
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const controller of this.requests.values()) controller.abort(new Error('MCP link closed'));
    this.requests.clear();
    this.tunnel.close();
  }
}

// info 一个 MCP host unit
export class McpEndpoint {
  readonly #options: McpEndpointOptions;
  readonly #identity: string;
  // info 不含凭据身份：era 记录与失效使用
  readonly #publicIdentity: string;
  readonly #links = new Set<Link>();
  readonly #flights = new Map<string, Flight>();
  readonly #crashStamps: number[] = [];
  #peer: McpPeer | undefined;
  #starting: Promise<McpPeer> | undefined;
  #subscription: McpPeerSubscription | undefined;
  #expectedClose = false;
  #exit: McpUpstreamExit | undefined;
  #state: McpUpstreamStatus['state'] = 'idle';
  #inFlight = 0;
  #idleTimer: ReturnType<typeof setTimeout> | undefined;
  #crashOpenUntil = 0;
  #stopped = false;

  constructor(options: McpEndpointOptions) {
    this.#options = options;
    this.#identity = mcpIdentity(options.spec);
    this.#publicIdentity = mcpPublicIdentity(options.spec);
  }

  // info 当前状态
  status(): McpUpstreamStatus {
    const lastPingAt = this.#peer?.lastPingAt;
    return {
      era: this.#options.era,
      state: this.#state,
      pid: this.#peer?.pid,
      links: this.#links.size,
      ...(lastPingAt !== undefined ? { lastPingAt } : {}),
      exit: this.#exit,
    };
  }

  // info 是否有请求或转发的资源订阅在运行
  busy(): boolean {
    return this.#inFlight > 0;
  }

  // info 所有 link 的 roots 并集（legacy roots/list 使用）
  roots(): McpRoot[] {
    const result: McpRoot[] = [];
    for (const link of this.#links) result.push(...link.roots);
    return result;
  }

  // info attach 一个会话
  attach(tunnel: McpTunnel): Link {
    const link = new Link(tunnel);
    this.#links.add(link);
    tunnel.start(
      (chunk) => {
        for (const line of link.decoder.push(chunk)) this.#onLine(link, line);
      },
      () => {
        link.close();
        this.#links.delete(link);
        this.#options.changed?.();
      },
    );
    this.#sendStatus(link);
    this.#options.changed?.();
    return link;
  }

  // info 会话释放：关闭它在本 unit 的所有请求
  detach(link: Link): void {
    link.close();
    this.#links.delete(link);
    this.#options.changed?.();
  }

  // info 手动重启：停止上游并清空崩溃历史，下一次请求重新启动
  restart(): void {
    this.#crashStamps.length = 0;
    this.#crashOpenUntil = 0;
    this.#exit = undefined;
    void this.#closePeer('restart');
    this.#state = 'idle';
    this.#notifyStatus();
  }

  // info 停止整个 unit
  async stop(reason: string): Promise<void> {
    if (this.#stopped) return;
    this.#stopped = true;
    this.#clearIdle();
    for (const link of this.#links) link.close();
    this.#links.clear();
    this.#subscription?.close();
    this.#subscription = undefined;
    for (const flight of this.#flights.values()) flight.controller.abort(new Error(reason));
    this.#flights.clear();
    await this.#closePeer(reason);
  }

  // info 处理一行 JSON
  #onLine(link: Link, line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (Array.isArray(message)) {
      for (const entry of message) this.#onMessage(link, entry);
      return;
    }
    this.#onMessage(link, message);
  }

  // info 分发一条 JSON-RPC 消息
  #onMessage(link: Link, message: unknown): void {
    if (!isRecord(message)) return;
    const id = message.id;
    const method = message.method;
    if (typeof method === 'string' && isRequestId(id)) {
      void this.#onRequest(link, id, method, isRecord(message.params) ? message.params : {});
      return;
    }
    if (typeof method === 'string') {
      this.#onNotification(link, method, isRecord(message.params) ? message.params : {});
    }
  }

  // info 会话 → host 通知
  #onNotification(link: Link, method: string, params: Record<string, unknown>): void {
    if (method === 'notifications/cancelled') {
      const requestId = params.requestId;
      if (!isRequestId(requestId)) return;
      const controller = link.requests.get(requestId);
      controller?.abort(new Error('Request cancelled by session'));
      link.requests.delete(requestId);
      return;
    }
    if (method === MCP_ROOTS_METHOD) {
      const roots = params.roots;
      if (!Array.isArray(roots)) return;
      link.roots = roots.filter(
        (root): root is McpRoot =>
          isRecord(root) && typeof root.uri === 'string' && (root.name === undefined || typeof root.name === 'string'),
      );
      return;
    }
    if (method === MCP_RESTART_METHOD) this.restart();
  }

  // info 处理会话请求
  async #onRequest(
    link: Link,
    id: string | number,
    method: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    if (this.#stopped) {
      this.#respondError(link, id, hostClosedError());
      return;
    }
    const controller = new AbortController();
    link.requests.set(id, controller);
    try {
      const meta = isRecord(params._meta) ? params._meta : {};
      const cacheHint = meta[OmpMeta.cache];
      const clean = stripHostMeta(params);
      const onProgress = makeProgressSender(link, id);
      // info 声明 elicitation 的请求可能产生用户交互，不缓存也不共享 in-flight
      const capabilitiesKey = clientCapabilitiesKeyOf(params._meta);
      const eliciting = hasElicitationCapability(params._meta);
      if (isCacheableMethod(method) && cacheHint !== MCP_NO_STORE && !eliciting) {
        const key = cacheParamsKey(params, capabilitiesKey);
        const entry = await this.#options.store.get(this.#identity, method, key);
        if (entry !== undefined && (isFresh(entry) || cacheHint === MCP_STALE_OK)) {
          const stale = !isFresh(entry);
          this.#respond(link, id, withStaleFlag(entry.result, stale));
          if (stale) void this.#revalidate(method, clean, key);
          return;
        }
        const result = await this.#sharedFetch(method, clean, controller.signal, onProgress, capabilitiesKey);
        if (!controller.signal.aborted) this.#respond(link, id, result);
        return;
      }
      const result = await this.#requestUpstream(method, clean, controller.signal, onProgress);
      if (!controller.signal.aborted) this.#respond(link, id, result);
    } catch (error) {
      if (!controller.signal.aborted) this.#respondError(link, id, error);
    } finally {
      link.requests.delete(id);
    }
  }

  // info 可缓存请求去重：首次请求创建 flight，后续请求共享
  #sharedFetch(
    method: string,
    params: Record<string, unknown>,
    signal: AbortSignal,
    onProgress?: (progress: Record<string, unknown>) => void,
    capabilitiesKey?: string,
  ): Promise<Record<string, unknown>> {
    const key = `${method}\u0000${cacheParamsKey(params, capabilitiesKey)}`;
    let flight = this.#flights.get(key);
    if (!flight) {
      const controller = new AbortController();
      const promise = this.#fetchAndStore(method, params, controller.signal, onProgress, capabilitiesKey).finally(() => {
        this.#flights.delete(key);
      });
      flight = { promise, controller };
      this.#flights.set(key, flight);
    }
    return raceSignal(flight.promise, signal);
  }

  // info 拉取并写入 store
  async #fetchAndStore(
    method: string,
    params: Record<string, unknown>,
    signal: AbortSignal,
    onProgress?: (progress: Record<string, unknown>) => void,
    capabilitiesKey?: string,
  ): Promise<Record<string, unknown>> {
    const result = await this.#requestUpstream(method, params, signal, onProgress);
    const ttl = typeof result.ttlMs === 'number' ? result.ttlMs : 0;
    await this.#options.store.put(this.#identity, method, cacheParamsKey(params, capabilitiesKey), result, ttl);
    return result;
  }

  // info 后台重新校验过期缓存
  async #revalidate(method: string, params: Record<string, unknown>, key: string): Promise<void> {
    try {
      const timeoutMs = this.#options.spec.timeoutMs > 0 ? this.#options.spec.timeoutMs : 30000;
      const requestDeadline = deadline(undefined, timeoutMs, 'MCP_REVALIDATE_TIMEOUT');
      try {
        const result = await this.#requestUpstream(method, params, requestDeadline.signal);
        const ttl = typeof result.ttlMs === 'number' ? result.ttlMs : 0;
        await this.#options.store.put(this.#identity, method, key, result, ttl);
        this.#options.changed?.();
      } finally {
        requestDeadline[Symbol.dispose]();
      }
    } catch {
      // info 后台刷新失败保留旧值，等待下一次请求
    }
  }

  // info 调用上游；惰性启动 peer
  async #requestUpstream(
    method: string,
    params: Record<string, unknown>,
    signal: AbortSignal,
    onProgress?: (progress: Record<string, unknown>) => void,
  ): Promise<Record<string, unknown>> {
    signal.throwIfAborted();
    this.#clearIdle();
    this.#inFlight++;
    try {
      const peer = await this.#ensurePeer(signal);
      try {
        return await peer.request(method, params, { signal, onProgress });
      } catch (error) {
        await this.#recoverEra(error);
        throw error;
      }
    } finally {
      this.#inFlight--;
      this.#scheduleIdle();
    }
  }

  // info modern server 拒绝本协议版本（-32022）时清除 era 记录，
  // info 让下一次 resolve 重新探测，可回退到握手时代链路
  async #recoverEra(error: unknown): Promise<void> {
    if (this.#options.era !== 'modern') return;
    if (!(error instanceof MCPTransportError) || error.rpc?.code !== MCPErrorCode.UnsupportedProtocolVersion) {
      return;
    }
    try {
      await this.#options.store.clearEra(this.#publicIdentity, 'modern');
    } catch {
      // info era 清理失败不影响本次错误透传
    }
  }

  // info 确保上游已启动
  async #ensurePeer(signal: AbortSignal): Promise<McpPeer> {
    if (this.#peer) return this.#peer;
    if (this.#starting) return raceSignal(this.#starting, signal);
    this.#assertStartAllowed();
    const startSignal = this.#options.spec.timeoutMs > 0
      ? AbortSignal.any([signal, AbortSignal.timeout(this.#options.spec.timeoutMs)])
      : signal;
    this.#state = 'starting';
    this.#notifyStatus();
    const starting = this.#options.upstreams
      .start(this.#options.spec, this.#options.era, this.#options.deps, startSignal)
      .then((peer) => {
        if (this.#stopped) {
          void peer.close('unit stopped');
          throw hostClosedError();
        }
        this.#peer = peer;
        this.#expectedClose = false;
        this.#exit = undefined;
        this.#state = 'running';
        this.#notifyStatus();
        this.#options.changed?.();
        void peer.closed.then((exit) => this.#onPeerExit(peer, exit));
        void this.#openListSubscription(peer);
        return peer;
      })
      .catch((error: unknown) => {
        // info 会话主动取消不计入崩溃历史
        if (signal.aborted && !this.#stopped) {
          this.#state = 'idle';
          this.#notifyStatus();
          throw error;
        }
        this.#recordCrash();
        this.#state = 'failed';
        this.#exit = { stderr: error instanceof Error ? error.message : String(error) };
        this.#notifyStatus();
        this.#options.changed?.();
        throw normalizeMCPTransportError(error, { transport: transportKind(this.#options.spec), stage: 'connect' });
      })
      .finally(() => {
        this.#starting = undefined;
      });
    this.#starting = starting;
    return starting;
  }

  // info 打开 host 自己的列表变更订阅：失效缓存并广播给会话
  async #openListSubscription(peer: McpPeer): Promise<void> {
    try {
      const subscription = await peer.listen(
        { toolsListChanged: true, promptsListChanged: true, resourcesListChanged: true },
        requestMeta(),
        (method, params) => this.#onUpstreamNotification(method, params),
      );
      if (this.#peer !== peer) {
        subscription.close();
        return;
      }
      this.#subscription = subscription;
    } catch {
      // info server 不支持订阅时仍可正常请求
    }
  }

  // info 上游列表变更：失效 store 并广播
  #onUpstreamNotification(method: string, params: Record<string, unknown>): void {
    for (const change of LIST_CHANGES) {
      if (change.notification === method) {
        void this.#options.store.invalidate(this.#identity, change.methods).then(
          () => this.#options.changed?.(),
          () => this.#options.changed?.(),
        );
      }
    }
    for (const link of this.#links) {
      if (link.closed) continue;
      link.send({ jsonrpc: '2.0', method, params });
    }
  }

  // info 上游异常退出
  #onPeerExit(peer: McpPeer, exit: McpUpstreamExit): void {
    if (this.#peer !== peer) return;
    this.#peer = undefined;
    this.#subscription?.close();
    this.#subscription = undefined;
    const expected = this.#expectedClose;
    this.#expectedClose = false;
    if (expected || this.#stopped) {
      this.#state = 'idle';
      this.#exit = undefined;
    } else {
      this.#recordCrash();
      this.#state = 'failed';
      this.#exit = exit;
    }
    this.#notifyStatus();
    this.#options.changed?.();
  }

  // info 关闭当前 peer
  async #closePeer(reason: string): Promise<void> {
    const peer = this.#peer;
    if (!peer) return;
    this.#expectedClose = true;
    this.#peer = undefined;
    this.#subscription?.close();
    this.#subscription = undefined;
    await peer.close(reason).catch(() => {});
    this.#state = 'idle';
    this.#exit = undefined;
    this.#notifyStatus();
  }

  // info 安排空闲停止
  #scheduleIdle(): void {
    if (this.#stopped || this.#options.idleMs <= 0 || this.#inFlight > 0 || !this.#peer) return;
    this.#clearIdle();
    this.#idleTimer = setTimeout(() => {
      this.#idleTimer = undefined;
      if (this.#inFlight > 0 || !this.#peer) return;
      this.#state = 'idle';
      void this.#closePeer('idle');
      this.#options.changed?.();
    }, this.#options.idleMs);
    this.#idleTimer.unref?.();
  }

  // info 清除空闲定时器
  #clearIdle(): void {
    if (this.#idleTimer === undefined) return;
    clearTimeout(this.#idleTimer);
    this.#idleTimer = undefined;
  }

  // info 崩溃保护：窗口内失败次数达到阈值后拒绝启动
  #recordCrash(): void {
    const now = Date.now();
    const windowMs = this.#options.crashWindowMs ?? DEFAULT_CRASH_WINDOW_MS;
    while (this.#crashStamps.length > 0 && now - this.#crashStamps[0] > windowMs) this.#crashStamps.shift();
    this.#crashStamps.push(now);
    const limit = this.#options.crashLimit ?? DEFAULT_CRASH_LIMIT;
    if (this.#crashStamps.length >= limit) {
      this.#crashOpenUntil = now + (this.#options.crashRefusalMs ?? DEFAULT_CRASH_REFUSAL_MS);
    }
  }

  // info 崩溃保护打开时拒绝启动
  #assertStartAllowed(): void {
    if (Date.now() >= this.#crashOpenUntil) return;
    throw new MCPTransportError({
      transport: transportKind(this.#options.spec),
      stage: 'connect',
      failure: 'connect',
      message: `MCP server 在短时间内连续失败，宿主暂停启动；请手动 reconnect 后重试`,
      retryable: false,
      data: JSON.stringify({ crashGuard: true }),
    });
  }

  // info 给会话回结果
  #respond(link: Link, id: string | number, result: Record<string, unknown>): void {
    if (link.closed) return;
    link.send({ jsonrpc: '2.0', id, result });
  }

  // info 给会话回错误
  #respondError(link: Link, id: string | number, error: unknown): void {
    if (link.closed) return;
    const normalized =
      error instanceof MCPTransportError
        ? error
        : normalizeMCPTransportError(error, { transport: transportKind(this.#options.spec), stage: 'receive' });
    const rpc: JsonRpcError = encodeHostError(normalized, this.#exit);
    link.send({ jsonrpc: '2.0', id, error: rpc });
  }

  // info 向所有会话广播状态
  #notifyStatus(): void {
    for (const link of this.#links) this.#sendStatus(link);
    this.#options.changed?.();
  }

  // info 向单个会话发送状态
  #sendStatus(link: Link): void {
    if (link.closed) return;
    link.send({ jsonrpc: '2.0', method: MCP_STATUS_METHOD, params: this.status() });
  }
}

// info 会话关闭错误
function hostClosedError(): MCPTransportError {
  return new MCPTransportError({
    transport: 'unknown',
    stage: 'connect',
    failure: 'closed',
    message: 'MCP host is stopped',
    retryable: false,
  });
}

// info 清理 host 私有 `_meta`，同时保留 progressToken 等上游可识别字段
function stripHostMeta(params: Record<string, unknown>): Record<string, unknown> {
  const meta = isRecord(params._meta) ? params._meta : undefined;
  if (!meta) return params;
  const clean: Record<string, unknown> = {};
  for (const key in meta) {
    if (key.startsWith('omp/')) continue;
    clean[key] = meta[key];
  }
  const result: Record<string, unknown> = { ...params };
  if (Object.keys(clean).length > 0) result._meta = clean;
  else delete result._meta;
  return result;
}

// info 给结果加 stale 标记
function withStaleFlag(result: Record<string, unknown>, stale: boolean): Record<string, unknown> {
  if (!stale) return result;
  const meta = isRecord(result._meta) ? result._meta : {};
  return { ...result, _meta: { ...meta, [OmpMeta.stale]: true } };
}

// info 为会话请求绑定进度转发
function makeProgressSender(link: Link, id: string | number) {
  return (progress: Record<string, unknown>): void => {
    if (link.closed) return;
    link.send({
      jsonrpc: '2.0',
      method: MCP_NOTIFICATION.progress,
      params: { ...progress, _meta: { progressToken: id } },
    });
  };
}

// info 让 Promise 响应 signal 中止
function raceSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

// info spec 到错误 transport 名
function transportKind(spec: McpServerSpec): McpHostErrorData['transport'] {
  return spec.transport === 'stdio' ? 'stdio' : 'http';
}

// info 缓存条目辅助导出（测试使用）
export function cacheEntryAge(entry: McpCacheEntry): number {
  return Date.now() - entry.receivedAt;
}

// info 等待上游退出后再报错（保留退出信息）
export async function waitExit(peer: McpPeer | undefined): Promise<McpUpstreamExit | undefined> {
  if (!peer) return undefined;
  const timeout = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), EXIT_WAIT_MS));
  return Promise.race([peer.closed, timeout]);
}
