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
  McpUpstreams,
} from './peer';
import {
  MCP_LEGACY_PROTOCOL_VERSION,
  MCP_NOTIFICATION,
  MCP_SUBSCRIPTION_ACKNOWLEDGED,
  requestMeta,
  subscriptionIdOf,
  type McpSubscriptionFilter,
} from './protocol';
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
function discoverResultOf(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || !Array.isArray(value.supportedVersions) || !isRecord(value.capabilities)) {
    return undefined;
  }
  return value;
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

// info 打开 legacy 会话：initialize → notifications/initialized
async function openLegacySession(upstream: StdioUpstream, signal?: AbortSignal): Promise<LegacySession> {
  const session = parseInitializeResult(
    await upstream.request('initialize', { ...MCP_LEGACY_INITIALIZE_PARAMS }, { signal }),
  );
  signal?.throwIfAborted();
  upstream.notify('notifications/initialized');
  return session;
}

// info 等待一段时间的 Promise
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// info modern peer：MCP 2026-07-28 直接转发
class ModernPeer implements McpPeer {
  readonly era: McpEra = 'modern';
  readonly closed: Promise<McpUpstreamExit>;
  readonly #upstream: StdioUpstream;
  readonly #listens = new Map<string | number, {
    sink: (method: string, params: Record<string, unknown>) => void;
    acknowledge(filter: McpSubscriptionFilter): void;
    close(): void;
  }>();

  constructor(upstream: StdioUpstream) {
    this.#upstream = upstream;
    this.closed = upstream.exited;
    upstream.onNotification = (method, params) => this.#onNotification(method, isRecord(params) ? params : {});
    void upstream.exited.then(() => {
      for (const listen of this.#listens.values()) listen.close();
      this.#listens.clear();
    });
  }

  get pid(): number | undefined {
    return this.#upstream.pid;
  }

  // info 分发订阅通知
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
    return this.#upstream.request(method, params, {
      signal: options?.signal,
      onProgress: options?.onProgress,
    });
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
    let id: string | number | undefined;
    const end = (): void => {
      if (id !== undefined) this.#listens.delete(id);
      ended.resolve();
    };
    const close = (): void => {
      end();
    };
    void this.#upstream
      .request(
        'subscriptions/listen',
        { notifications: filter, _meta: meta },
        {
          signal,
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
          acknowledged.reject(normalizeMCPTransportError(error, { transport: 'stdio', stage: 'receive' }));
          end();
        },
      );
    const onAbort = (): void => {
      close();
      acknowledged.reject(abortReason(signal as AbortSignal));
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
    await this.#upstream.close();
  }
}

// info legacy peer：持有 initialize 会话并转换为现代语义
class LegacyPeer implements McpPeer {
  readonly era: McpEra = 'legacy';
  readonly closed: Promise<McpUpstreamExit>;
  readonly #upstream: StdioUpstream;
  readonly #session: LegacySession;
  readonly #listens = new Set<{
    acknowledged: McpSubscriptionFilter;
    uris: Set<string>;
    sink: (method: string, params: Record<string, unknown>) => void;
    end(): void;
  }>();
  readonly #subscribed = new Set<string>();
  readonly #backlog: ServerNotification[] = [];

  constructor(upstream: StdioUpstream, session: LegacySession, earlier: ServerNotification[]) {
    this.#upstream = upstream;
    this.#session = session;
    this.closed = upstream.exited;
    for (const notification of earlier) this.#onNotification(notification.method, notification.params);
    upstream.onNotification = (method, params) => this.#onNotification(method, isRecord(params) ? params : {});
    void upstream.exited.then(() => {
      this.#subscribed.clear();
      for (const listen of this.#listens) listen.end();
      this.#listens.clear();
    });
  }

  get pid(): number | undefined {
    return this.#upstream.pid;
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
      result = await this.#upstream.request(method, legacyParams, {
        signal: options?.signal,
        onProgress: options?.onProgress,
      });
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
      await this.#upstream.request('resources/subscribe', { uri }, { signal });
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
          this.#upstream.notify('resources/unsubscribe', { uri });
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
    await this.#upstream.close();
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

// info 请求结果为 outcome，便于 race
type Outcome = { value: unknown } | { error: unknown };

// info 把请求转为 outcome
function outcomeOf(request: Promise<unknown>): Promise<Outcome> {
  return request.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
}

// info modern 专属错误码（-32020/-32021/-32022）
function isModernError(error: unknown): boolean {
  return (
    error instanceof MCPTransportError &&
    error.rpc !== undefined &&
    (error.rpc.code === -32020 || error.rpc.code === -32021 || error.rpc.code === -32022)
  );
}

// info legacy server 允许的请求：ping 与 roots/list
function legacyRequestHandler(deps: McpPeerDeps) {
  return async (method: string): Promise<unknown> => {
    if (method === 'ping') return {};
    if (method === 'roots/list') return { roots: deps.roots() };
    throw Object.assign(new Error(`Unsupported server request: ${method}`), { code: -32601 });
  };
}

// info 探测 stdio 上游
async function probeStdio(
  upstream: StdioUpstream,
  deps: McpPeerDeps,
  signal: AbortSignal,
): Promise<McpProbeResult> {
  upstream.onRequest = legacyRequestHandler(deps);
  await upstream.connect(deps.spawn, signal);
  const discover = outcomeOf(upstream.request('server/discover', { _meta: requestMeta() }, { signal }));
  const initialize = outcomeOf(upstream.request('initialize', { ...MCP_LEGACY_INITIALIZE_PARAMS }, { signal }));
  const discovered = await Promise.race([
    discover,
    initialize.then((outcome) =>
      'value' in outcome ? Promise.race([discover, sleep(PROBE_DISCOVER_GRACE_MS).then(() => undefined)]) : discover,
    ),
  ]);
  if (discovered) {
    if ('error' in discovered) {
      if (isModernError(discovered.error)) return { era: 'modern' };
    } else {
      const result = discoverResultOf(discovered.value);
      if (result) return { era: 'modern', discover: result };
    }
  }
  const initialized = await initialize;
  if ('error' in initialized) throw initialized.error;
  return { era: 'legacy', discover: legacyDiscover(parseInitializeResult(initialized.value)) };
}

// info 给启动错误补齐 stderr 尾部
function startError(error: unknown, upstream: StdioUpstream): MCPTransportError {
  const normalized = normalizeMCPTransportError(error, { transport: 'stdio', stage: 'connect' });
  const stderr = upstream.stderrTail().trim();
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

// info 拒绝尚未接入的远程上游
function unsupportedRemote(spec: McpServerSpec): MCPTransportError {
  return new MCPTransportError({
    transport: 'http',
    stage: 'connect',
    failure: 'connect',
    message: `MCP host P0 尚未接入 ${spec.transport} 上游；请使用 stdio server 或等待 P8-05 远程切片`,
    retryable: false,
  });
}

// info host 访问上游的默认实现
export const mcpUpstreams: McpUpstreams = {
  async probe(spec, deps, signal) {
    if (spec.transport !== 'stdio') throw unsupportedRemote(spec);
    const timeoutMs = spec.timeoutMs > 0 ? spec.timeoutMs : PROBE_TIMEOUT_MS;
    const bound = AbortSignal.timeout(timeoutMs);
    const probeSignal = signal ? AbortSignal.any([signal, bound]) : bound;
    const upstream = new StdioUpstream(spec);
    try {
      return await probeStdio(upstream, deps, probeSignal);
    } catch (error) {
      if (bound.aborted && !signal?.aborted) {
        const stderr = upstream.stderrTail().trim();
        throw new MCPTransportError({
          transport: 'stdio',
          stage: 'connect',
          failure: 'timeout',
          message: `MCP server did not answer within ${timeoutMs}ms${stderr ? `\n${stderr}` : ''}`,
          retryable: false,
          cause: error,
        });
      }
      throw startError(error, upstream);
    } finally {
      await upstream.close().catch(() => {});
    }
  },

  async start(spec, era, deps, signal) {
    if (spec.transport !== 'stdio') throw unsupportedRemote(spec);
    const upstream = new StdioUpstream(spec);
    try {
      if (era === 'modern') {
        await upstream.connect(deps.spawn, signal);
        return new ModernPeer(upstream);
      }
      upstream.onRequest = legacyRequestHandler(deps);
      // info server 可能在 initialize 后立刻通知，先收集再交给 peer
      const earlier: ServerNotification[] = [];
      upstream.onNotification = (method, params) => {
        earlier.push({ method, params: isRecord(params) ? params : {} });
      };
      await upstream.connect(deps.spawn, signal);
      const session = await openLegacySession(upstream, signal);
      return new LegacyPeer(upstream, session, earlier);
    } catch (error) {
      await upstream.close().catch(() => {});
      throw startError(error, upstream);
    }
  },
};
