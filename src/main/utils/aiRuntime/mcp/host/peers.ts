// info MCP host 的上游实现：modern peer 直接转发，legacy peer 持有 initialize 会话
// info probe 用一次性上游判断 era；start 启动可长期服务的 peer
// info P0 覆盖 stdio；http/sse 上游在 P8-05 P1 切片接入

import {
  isRecord,
  type McpEra,
  type McpServerSpec,
  type McpUpstreamExit,
} from './contract';
import { MCPTransportError, normalizeMCPTransportError, abortReason } from './errors';
import type {
  McpPeer,
  McpPeerDeps,
  McpPeerRequestOptions,
  McpPeerSubscription,
  McpProbeResult,
  McpUpstream,
  McpUpstreams,
} from './peer';
import {
  isModernErrorCode,
  MCP_LEGACY_PROTOCOL_VERSION,
  MCP_NOTIFICATION,
  MCP_PROTOCOL_VERSION,
  MCP_SUBSCRIPTION_ACKNOWLEDGED,
  MCPErrorCode,
  requestMeta,
  subscriptionIdOf,
  supportedVersionsOf,
  type McpSubscriptionFilter,
} from './protocol';
import { HttpUpstream } from './remoteHttp';
import { SseUpstream } from './remoteSse';
import { MCP_LEGACY_TTL_MS } from './store';
import { StdioUpstream } from './stdio';

// info 探测时若 legacy 先回答 initialize，再给 modern 的 discover 多久宽限
const PROBE_DISCOVER_GRACE_MS = 250;
// info 未配置 timeout 时的探测上限
const PROBE_TIMEOUT_MS = 30000;

// info legacy 在无订阅时保留的通知条数
const LEGACY_NOTIFICATION_BACKLOG = 100;

// info 保留的 `_meta` 前缀：legacy 不识别
const RESERVED_META_PREFIX = 'io.modelcontextprotocol/';

// info initialize 参数
export const MCP_LEGACY_INITIALIZE_PARAMS = {
  protocolVersion: MCP_LEGACY_PROTOCOL_VERSION,
  capabilities: { roots: { listChanged: false } },
  clientInfo: { name: 'yuna-mcp-host', version: '1.0.0' },
};

// info initialize 结果
interface LegacySession {
  protocolVersion: string;
  capabilities: Record<string, unknown>;
  serverInfo: { name: string; version: string };
  instructions?: string;
}

// info 服务端通知
interface ServerNotification {
  method: string;
  params: Record<string, unknown>;
}

// info 判断 record 能力字段
function capability(value: unknown, name: string): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const entry = value[name];
  return isRecord(entry) ? entry : undefined;
}

// info 解析 initialize 结果
function parseInitializeResult(result: unknown): LegacySession {
  if (!isRecord(result) || typeof result.protocolVersion !== 'string') {
    throw new MCPTransportError({
      transport: 'stdio',
      stage: 'protocol',
      failure: 'malformed_response',
      message: 'MCP server answered initialize without a protocol version',
      retryable: false,
    });
  }
  const serverInfo = isRecord(result.serverInfo) ? result.serverInfo : undefined;
  return {
    protocolVersion: result.protocolVersion,
    capabilities: isRecord(result.capabilities) ? result.capabilities : {},
    serverInfo: {
      name: typeof serverInfo?.name === 'string' ? serverInfo.name : 'unknown',
      version: typeof serverInfo?.version === 'string' ? serverInfo.version : 'unknown',
    },
    instructions: typeof result.instructions === 'string' ? result.instructions : undefined,
  };
}

// info legacy 的 discover 合成结果
function legacyDiscover(session: LegacySession): Record<string, unknown> {
  return {
    resultType: 'complete',
    supportedVersions: ['2026-07-28'],
    capabilities: session.capabilities,
    instructions: session.instructions,
    ttlMs: MCP_LEGACY_TTL_MS,
    cacheScope: 'private',
    _meta: { 'io.modelcontextprotocol/serverInfo': session.serverInfo },
  };
}

// info 校验 modern discover 结果
// info supportedVersions 必须包含本仓会话声明的协议版本，否则该 server 属于握手时代
export function discoverResultOf(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || !Array.isArray(value.supportedVersions) || !isRecord(value.capabilities)) {
    return undefined;
  }
  const supportedVersions = value.supportedVersions.filter(
    (version): version is string => typeof version === 'string',
  );
  if (!supportedVersions.includes(MCP_PROTOCOL_VERSION)) return undefined;
  return { ...value, supportedVersions };
}

// info 订阅过滤器归一化
function subscriptionFilterOf(value: unknown): McpSubscriptionFilter {
  if (!isRecord(value)) return {};
  const filter: McpSubscriptionFilter = {};
  if (value.toolsListChanged === true) filter.toolsListChanged = true;
  if (value.promptsListChanged === true) filter.promptsListChanged = true;
  if (value.resourcesListChanged === true) filter.resourcesListChanged = true;
  if (Array.isArray(value.resourceSubscriptions)) {
    filter.resourceSubscriptions = value.resourceSubscriptions.filter(
      (uri): uri is string => typeof uri === 'string',
    );
  }
  return filter;
}

// info 打开 legacy 会话：initialize → notifications/initialized → 可选 GET 监听
async function openLegacySession(upstream: McpUpstream, signal?: AbortSignal): Promise<LegacySession> {
  const session = parseInitializeResult(
    await upstream.request('initialize', { ...MCP_LEGACY_INITIALIZE_PARAMS }, { signal }),
  );
  signal?.throwIfAborted();
  upstream.setProtocolVersion?.(session.protocolVersion);
  await upstream.notify('notifications/initialized');
  signal?.throwIfAborted();
  if (upstream instanceof HttpUpstream) await upstream.startSSEListener(signal);
  return session;
}

// info 等待一段时间的 Promise
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// info 按 spec 与 era 选择上游实现
function upstreamFor(spec: McpServerSpec, era: McpEra): McpUpstream {
  if (spec.transport === 'stdio') return new StdioUpstream(spec);
  if (spec.transport === 'http') return new HttpUpstream(spec, era);
  if (era === 'modern') {
    throw new MCPTransportError({
      transport: 'http',
      stage: 'connect',
      failure: 'unknown',
      message: 'The HTTP+SSE transport predates MCP 2026-07-28; configure the server as http',
      retryable: false,
    });
  }
  return new SseUpstream(spec);
}

// info 连接上游：stdio 需要注入子进程启动器，远程自行建连
function connectUpstream(upstream: McpUpstream, deps: McpPeerDeps, signal?: AbortSignal): Promise<void> {
  if (upstream instanceof StdioUpstream) return upstream.connect(deps.spawn, signal);
  if (upstream instanceof SseUpstream) return upstream.connect(signal);
  if (upstream instanceof HttpUpstream) return upstream.connect();
  return Promise.resolve();
}

// info peer 与上游之间的统一线缆：请求恒抛 MCPTransportError，通知与进度分流
class PeerWire {
  readonly upstream: McpUpstream;
  readonly kind: 'stdio' | 'http';
  readonly closed: Promise<McpUpstreamExit>;
  // info 除 progress 之外的服务器通知
  onNotification: (method: string, params: Record<string, unknown>) => void = () => undefined;

  constructor(upstream: McpUpstream) {
    this.upstream = upstream;
    this.kind = upstream instanceof StdioUpstream ? 'stdio' : 'http';
    this.closed = upstream.exited;
    upstream.onNotification = (method, params) => {
      // info progress 属于单个请求，由上游交给该请求的回调
      if (method === MCP_NOTIFICATION.progress) return;
      try {
        this.onNotification(method, isRecord(params) ? params : {});
      } catch {
        // info 通知处理器失败不影响传输
      }
    };
  }

  // info stdio 子进程 pid
  get pid(): number | undefined {
    return this.upstream instanceof StdioUpstream ? this.upstream.pid : undefined;
  }

  // info 最近一次连接心跳时刻（仅远程上游携带）
  get lastPingAt(): number | undefined {
    return this.upstream.lastPingAt;
  }

  // info 发送请求并归一化错误
  async call(
    method: string,
    params: Record<string, unknown>,
    options?: McpPeerRequestOptions,
  ): Promise<Record<string, unknown>> {
    try {
      const result = await this.upstream.request(method, params, options);
      if (!isRecord(result)) {
        throw new MCPTransportError({
          transport: this.kind,
          stage: 'decode',
          failure: 'malformed_response',
          message: `MCP server answered ${method} with a result that is not an object`,
          retryable: false,
        });
      }
      return result;
    } catch (error) {
      throw normalizeMCPTransportError(error, { transport: this.kind, stage: 'receive' });
    }
  }

  // info 尽力发送通知
  notify(method: string, params: Record<string, unknown>): void {
    void Promise.resolve(this.upstream.notify(method, params)).catch(() => undefined);
  }

  // info 上游已消失
  lost(): MCPTransportError {
    return new MCPTransportError({
      transport: this.kind,
      stage: 'receive',
      failure: 'closed',
      message: 'MCP upstream went away',
      retryable: false,
    });
  }

  // info 调用方 signal 已取消
  aborted(signal: AbortSignal | undefined): MCPTransportError {
    return normalizeMCPTransportError(signal?.reason ?? new Error('Aborted'), {
      transport: this.kind,
      stage: 'receive',
    });
  }
}

// info modern peer：MCP 2026-07-28 直接转发
class ModernPeer implements McpPeer {
  readonly era: McpEra = 'modern';
  readonly closed: Promise<McpUpstreamExit>;
  readonly #wire: PeerWire;
  readonly #listens = new Map<string | number, {
    sink: (method: string, params: Record<string, unknown>) => void;
    acknowledge(filter: McpSubscriptionFilter): void;
    close(): void;
  }>();

  constructor(wire: PeerWire) {
    this.#wire = wire;
    this.closed = wire.closed;
    wire.onNotification = (method, params) => this.#onNotification(method, params);
    void wire.closed.then(() => {
      for (const listen of this.#listens.values()) listen.close();
      this.#listens.clear();
    });
  }

  get pid(): number | undefined {
    return this.#wire.pid;
  }

  // info 最近一次连接心跳时刻
  get lastPingAt(): number | undefined {
    return this.#wire.lastPingAt;
  }

  // info 分发服务器通知
  #onNotification(method: string, params: Record<string, unknown>): void {
    if (method === 'notifications/cancelled') {
      const id = params.requestId;
      if (typeof id === 'string' || typeof id === 'number') this.#listens.get(id)?.close();
      return;
    }
    const id = subscriptionIdOf(params);
    const listen = id === undefined ? undefined : this.#listens.get(id);
    if (!listen) return;
    if (method === MCP_SUBSCRIPTION_ACKNOWLEDGED) {
      listen.acknowledge(subscriptionFilterOf(params.notifications));
      return;
    }
    const meta = isRecord(params._meta) ? { ...params._meta } : {};
    delete meta['io.modelcontextprotocol/subscriptionId'];
    listen.sink(method, { ...params, _meta: meta });
  }

  request(
    method: string,
    params: Record<string, unknown>,
    options?: McpPeerRequestOptions,
  ): Promise<Record<string, unknown>> {
    return this.#wire.call(method, params, options);
  }

  listen(
    filter: McpSubscriptionFilter,
    meta: Record<string, unknown>,
    sink: (method: string, params: Record<string, unknown>) => void,
    signal?: AbortSignal,
  ): Promise<McpPeerSubscription> {
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    const acknowledged = deferred<McpSubscriptionFilter>();
    const ended = deferred<void>();
    const controller = new AbortController();
    const listenSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    let id: string | number | undefined;
    const end = (): void => {
      if (id !== undefined) this.#listens.delete(id);
      ended.resolve();
      if (!controller.signal.aborted) controller.abort();
    };
    const close = (): void => {
      end();
    };
    void this.#wire
      .call(
        'subscriptions/listen',
        { notifications: filter, _meta: meta },
        {
          signal: listenSignal,
          onRequestId: (allocated) => {
            id = allocated;
            this.#listens.set(allocated, {
              sink,
              acknowledge: (subset) => acknowledged.resolve(subset),
              close,
            });
          },
        },
      )
      .then(
        () => end(),
        (error: unknown) => {
          acknowledged.reject(normalizeMCPTransportError(error, { transport: this.#wire.kind, stage: 'receive' }));
          end();
        },
      );
    const onAbort = (): void => {
      close();
      acknowledged.reject(this.#wire.aborted(signal));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    return acknowledged.promise.then(
      (subset) => {
        signal?.removeEventListener('abort', onAbort);
        return { acknowledged: subset, ended: ended.promise, close };
      },
      (error: unknown) => {
        signal?.removeEventListener('abort', onAbort);
        throw error;
      },
    );
  }

  async close(reason: string): Promise<void> {
    void reason;
    await this.#wire.upstream.close();
  }
}

// info legacy peer：持有 initialize 会话并转换为现代语义
class LegacyPeer implements McpPeer {
  readonly era: McpEra = 'legacy';
  readonly closed: Promise<McpUpstreamExit>;
  readonly #wire: PeerWire;
  readonly #session: LegacySession;
  readonly #listens = new Set<{
    acknowledged: McpSubscriptionFilter;
    uris: Set<string>;
    sink: (method: string, params: Record<string, unknown>) => void;
    end(): void;
  }>();
  readonly #subscribed = new Set<string>();
  readonly #backlog: ServerNotification[] = [];

  constructor(wire: PeerWire, session: LegacySession, earlier: ServerNotification[]) {
    this.#wire = wire;
    this.#session = session;
    this.closed = wire.closed;
    for (const notification of earlier) this.#onNotification(notification.method, notification.params);
    wire.onNotification = (method, params) => this.#onNotification(method, params);
    void wire.closed.then(() => {
      this.#subscribed.clear();
      for (const listen of this.#listens) listen.end();
      this.#listens.clear();
    });
  }

  get pid(): number | undefined {
    return this.#wire.pid;
  }

  // info 最近一次连接心跳时刻
  get lastPingAt(): number | undefined {
    return this.#wire.lastPingAt;
  }

  // info legacy 通知按能力与订阅过滤
  #onNotification(method: string, params: Record<string, unknown>): void {
    if (method === 'notifications/cancelled') return;
    const filtered =
      method === MCP_NOTIFICATION.toolsListChanged ||
      method === MCP_NOTIFICATION.promptsListChanged ||
      method === MCP_NOTIFICATION.resourcesListChanged ||
      method === MCP_NOTIFICATION.resourcesUpdated;
    if (!filtered) {
      if (this.#listens.size === 0) {
        this.#backlog.push({ method, params });
        if (this.#backlog.length > LEGACY_NOTIFICATION_BACKLOG) this.#backlog.shift();
        return;
      }
      for (const listen of this.#listens) this.#deliver(listen, method, params);
      return;
    }
    for (const listen of this.#listens) {
      const wanted =
        method === MCP_NOTIFICATION.toolsListChanged
          ? listen.acknowledged.toolsListChanged === true
          : method === MCP_NOTIFICATION.promptsListChanged
            ? listen.acknowledged.promptsListChanged === true
            : method === MCP_NOTIFICATION.resourcesListChanged
              ? listen.acknowledged.resourcesListChanged === true
              : typeof params.uri === 'string' && listen.uris.has(params.uri);
      if (wanted) this.#deliver(listen, method, params);
    }
  }

  // info 单个订阅 sink 失败不影响其他订阅
  #deliver(
    listen: { sink: (method: string, params: Record<string, unknown>) => void },
    method: string,
    params: Record<string, unknown>,
  ): void {
    try {
      listen.sink(method, params);
    } catch {
      // info sink 异常忽略
    }
  }

  async request(
    method: string,
    params: Record<string, unknown>,
    options?: McpPeerRequestOptions,
  ): Promise<Record<string, unknown>> {
    if (method === 'server/discover') return legacyDiscover(this.#session);
    const legacyParams: Record<string, unknown> = { ...params };
    delete legacyParams.inputResponses;
    delete legacyParams.requestState;
    if (isRecord(legacyParams._meta)) {
      const meta: Record<string, unknown> = {};
      let kept = false;
      for (const key in legacyParams._meta) {
        if (key.startsWith(RESERVED_META_PREFIX)) continue;
        meta[key] = legacyParams._meta[key];
        kept = true;
      }
      if (kept) legacyParams._meta = meta;
      else delete legacyParams._meta;
    }
    let result: Record<string, unknown>;
    try {
      result = await this.#wire.call(method, legacyParams, options);
    } catch (error) {
      const unsupported =
        error instanceof MCPTransportError && error.rpc !== undefined && error.rpc.code === -32601;
      if (method !== 'resources/templates/list' || !unsupported) throw error;
      result = { resourceTemplates: [] };
    }
    if (
      method === 'tools/list' ||
      method === 'prompts/list' ||
      method === 'resources/list' ||
      method === 'resources/templates/list'
    ) {
      return { ...result, resultType: 'complete', ttlMs: MCP_LEGACY_TTL_MS, cacheScope: 'private' };
    }
    if (method === 'resources/read') {
      return { ...result, resultType: 'complete', ttlMs: 0, cacheScope: 'private' };
    }
    return { ...result, resultType: 'complete' };
  }

  async listen(
    filter: McpSubscriptionFilter,
    meta: Record<string, unknown>,
    sink: (method: string, params: Record<string, unknown>) => void,
    signal?: AbortSignal,
  ): Promise<McpPeerSubscription> {
    void meta;
    if (signal?.aborted) throw abortReason(signal);
    const capabilities = this.#session.capabilities;
    const acknowledged: McpSubscriptionFilter = {};
    if (filter.toolsListChanged && capability(capabilities, 'tools')?.listChanged === true) {
      acknowledged.toolsListChanged = true;
    }
    if (filter.promptsListChanged && capability(capabilities, 'prompts')?.listChanged === true) {
      acknowledged.promptsListChanged = true;
    }
    if (filter.resourcesListChanged && capability(capabilities, 'resources')?.listChanged === true) {
      acknowledged.resourcesListChanged = true;
    }
    const uris = new Set(
      capability(capabilities, 'resources')?.subscribe === true
        ? filter.resourceSubscriptions ?? []
        : [],
    );
    if (uris.size > 0) acknowledged.resourceSubscriptions = [...uris];
    for (const uri of uris) {
      await this.#wire.call('resources/subscribe', { uri }, { signal });
      this.#subscribed.add(uri);
    }
    const ended = deferred<void>();
    const listen = {
      acknowledged,
      uris,
      sink,
      end: (): void => {
        if (!this.#listens.delete(listen)) return;
        for (const uri of uris) {
          if (!this.#subscribed.delete(uri)) continue;
          this.#wire.notify('resources/unsubscribe', { uri });
        }
        ended.resolve();
      },
    };
    this.#listens.add(listen);
    for (const notification of this.#backlog.splice(0)) this.#deliver(listen, notification.method, notification.params);
    return { acknowledged, ended: ended.promise, close: listen.end };
  }

  async close(reason: string): Promise<void> {
    void reason;
    await this.#wire.upstream.close();
  }
}

// info 延迟对象
function deferred<T>(): { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// info 请求结果为 outcome，便于并发竞速而不提前抛出
type Outcome<T = unknown> = { value: T } | { error: unknown };

// info 把请求转为 outcome
function outcomeOf<T>(request: Promise<T>): Promise<Outcome<T>> {
  return request.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
}

// info 握手时代 server 可接受的协议版本集合
const LEGACY_PROTOCOL_VERSIONS = new Set([
  MCP_LEGACY_PROTOCOL_VERSION,
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

// info 从失败的 discover 判定 era：
// info - 仅现代协议会发出的错误码 → modern；
// info - 拒绝本版本但 supported 列出握手时代版本 → legacy；
// info - 其他失败不构成 era 证据，返回 undefined
export function eraOfDiscoverError(error: unknown): McpEra | undefined {
  if (!(error instanceof MCPTransportError) || error.rpc === undefined) return undefined;
  if (error.rpc.code !== MCPErrorCode.UnsupportedProtocolVersion) {
    return isModernErrorCode(error.rpc.code) ? 'modern' : undefined;
  }
  const supported = supportedVersionsOf(error.rpc.data);
  const handshake =
    supported.length > 0 && supported.some((version) => LEGACY_PROTOCOL_VERSIONS.has(version));
  return handshake ? 'legacy' : 'modern';
}

// info legacy server 允许的请求：ping 与 roots/list
function legacyRequestHandler(deps: McpPeerDeps) {
  return async (method: string): Promise<unknown> => {
    if (method === 'ping') return {};
    if (method === 'roots/list') return { roots: deps.roots() };
    throw Object.assign(new Error(`Unsupported server request: ${method}`), {
      code: MCPErrorCode.MethodNotFound,
    });
  };
}

// info 探测 stdio 上游：先发 initialize
// info 握手时代 server 要求 initialize 是首个请求（严格 server 收到其他请求会退出），
// info 所以先完成握手；只有握手后再问 server/discover，回答包含本版本才判 modern
async function probeStdio(
  upstream: StdioUpstream,
  deps: McpPeerDeps,
  signal: AbortSignal,
): Promise<McpProbeResult> {
  upstream.onRequest = legacyRequestHandler(deps);
  await upstream.connect(deps.spawn, signal);
  const initialized = await outcomeOf(openLegacySession(upstream, signal));
  if ('error' in initialized) {
    // info server 拒绝握手，可能只支持 2026-07-28：再问一次自己的发现请求
    const discovered = await outcomeOf(
      upstream.request('server/discover', { _meta: requestMeta() }, { signal }),
    );
    if ('error' in discovered) {
      if (eraOfDiscoverError(discovered.error) === 'modern') return { era: 'modern' };
    } else {
      const result = discoverResultOf(discovered.value);
      if (result) return { era: 'modern', discover: result };
    }
    throw initialized.error;
  }
  const discovered = await Promise.race([
    outcomeOf(upstream.request('server/discover', { _meta: requestMeta() }, { signal })),
    sleep(PROBE_DISCOVER_GRACE_MS).then(() => undefined),
  ]);
  if (discovered && !('error' in discovered)) {
    const result = discoverResultOf(discovered.value);
    if (result) return { era: 'modern', discover: result };
  }
  return { era: 'legacy', discover: legacyDiscover(initialized.value) };
}

// info 给启动错误补齐 stderr 尾部（仅 stdio）
function startError(error: unknown, upstream: McpUpstream): MCPTransportError {
  const kind = upstream instanceof StdioUpstream ? 'stdio' : 'http';
  const normalized = normalizeMCPTransportError(error, { transport: kind, stage: 'connect' });
  const stderr = upstream instanceof StdioUpstream ? upstream.stderrTail().trim() : '';
  if (stderr.length === 0) return normalized;
  return new MCPTransportError({
    transport: normalized.transport,
    stage: normalized.stage,
    failure: normalized.failure,
    message: `${normalized.message}\n${stderr}`,
    retryable: normalized.retryable,
    code: normalized.code,
    data: normalized.data,
    traceId: normalized.traceId,
    rpc: normalized.rpc,
    cause: normalized,
  });
}

// info HTTP 状态失败可回退到 legacy 的状态码
// info 415/422 分别是不同版本 rmcp 无法把 POST 当作现代请求解析时的响应
const LEGACY_HTTP_STATUS: Record<number, true> = {
  400: true,
  404: true,
  405: true,
  415: true,
  422: true,
};

// info 判断状态码是否属于可回退 legacy 的探测失败（鉴权挑战不在其中）
export function isLegacyFallbackHttpStatus(status: number): boolean {
  return Object.hasOwn(LEGACY_HTTP_STATUS, status);
}

// info 取失败背后的 HTTP 状态码
function httpStatusOf(error: MCPTransportError): number | undefined {
  const status = error.failure === 'http_status' ? error : error.cause;
  return status instanceof MCPTransportError && status.failure === 'http_status' && typeof status.code === 'number'
    ? status.code
    : undefined;
}

// info 探测 Streamable HTTP：先试 modern discover，明确拒绝再回退 legacy 握手
async function probeHttp(
  spec: McpServerSpec,
  deps: McpPeerDeps,
  signal: AbortSignal,
): Promise<McpProbeResult> {
  const modern = upstreamFor(spec, 'modern');
  try {
    await connectUpstream(modern, deps, signal);
    const result = discoverResultOf(await modern.request('server/discover', { _meta: requestMeta() }, { signal }));
    if (result) return { era: 'modern', discover: result };
  } catch (error) {
    const era = eraOfDiscoverError(error);
    if (era === 'modern') return { era };
    // info 鉴权挑战、网络故障等属于调用方可见错误，不视为 legacy 证据
    if (!(error instanceof MCPTransportError)) throw error;
    // info server 若在 supported 中列出握手时代版本，说明它请求走握手，无论状态码为何
    if (era !== 'legacy') {
      const status = httpStatusOf(error);
      const refused = status === undefined ? error.failure === 'json_rpc' : isLegacyFallbackHttpStatus(status);
      if (!refused) throw error;
    }
  } finally {
    await modern.close();
  }
  return probeHandshake(spec, deps, signal);
}

// info 用一次 initialize 确认 legacy 远程 server
async function probeHandshake(
  spec: McpServerSpec,
  deps: McpPeerDeps,
  signal: AbortSignal,
): Promise<McpProbeResult> {
  const legacy = upstreamFor(spec, 'legacy');
  legacy.onRequest = legacyRequestHandler(deps);
  try {
    await connectUpstream(legacy, deps, signal);
    return { era: 'legacy', discover: legacyDiscover(await openLegacySession(legacy, signal)) };
  } finally {
    await legacy.close().catch(() => {});
  }
}

// info host 访问上游的默认实现
export const mcpUpstreams: McpUpstreams = {
  async probe(spec, deps, signal) {
    const timeoutMs = spec.timeoutMs > 0 ? spec.timeoutMs : PROBE_TIMEOUT_MS;
    const bound = AbortSignal.timeout(timeoutMs);
    const probeSignal = signal ? AbortSignal.any([signal, bound]) : bound;
    const stdio = spec.transport === 'stdio' ? new StdioUpstream(spec) : undefined;
    try {
      if (stdio) return await probeStdio(stdio, deps, probeSignal);
      if (spec.transport === 'sse') return await probeHandshake(spec, deps, probeSignal);
      return await probeHttp(spec, deps, probeSignal);
    } catch (error) {
      const kind = stdio ? 'stdio' : 'http';
      if (bound.aborted && !signal?.aborted) {
        const stderr = stdio?.stderrTail().trim();
        throw new MCPTransportError({
          transport: kind,
          stage: 'connect',
          failure: 'timeout',
          message: `MCP server did not answer within ${timeoutMs}ms${stderr ? `\n${stderr}` : ''}`,
          retryable: false,
          cause: error,
        });
      }
      if (stdio) throw startError(error, stdio);
      throw normalizeMCPTransportError(error, { transport: kind, stage: 'connect' });
    } finally {
      await stdio?.close().catch(() => {});
    }
  },

  async start(spec, era, deps, signal) {
    const upstream = upstreamFor(spec, era);
    const wire = new PeerWire(upstream);
    try {
      if (era === 'modern') {
        const peer = new ModernPeer(wire);
        await connectUpstream(upstream, deps, signal);
        return peer;
      }
      upstream.onRequest = legacyRequestHandler(deps);
      // info server 可能在 initialize 后立刻通知，先收集再交给 peer
      const earlier: ServerNotification[] = [];
      wire.onNotification = (method, params) => {
        earlier.push({ method, params });
      };
      await connectUpstream(upstream, deps, signal);
      const session = await openLegacySession(upstream, signal);
      return new LegacyPeer(wire, session, earlier);
    } catch (error) {
      await upstream.close().catch(() => {});
      throw startError(error, upstream);
    }
  },
};
