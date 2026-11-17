// info MCP HTTP 请求包装器
// info 在真实发送前应用请求头策略，并为 HTTPS 连接注入自定义 CA
// info TLS 证书失败转换为可读错误，不静默退回系统证书

import { createHash } from 'node:crypto';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  Agent,
  fetch as undiciFetch,
  type Dispatcher,
  type RequestInit as UndiciRequestInit,
} from 'undici';
import { mergeMcpHeaders, type McpHeaderSources } from './mcpHttpHeadersCore';

// info TLS 证书错误识别特征
const TLS_ERROR_PATTERN = /(CERT|TLS|SSL|EPROTO|UNABLE_TO_VERIFY|SELF_SIGNED|DEPTH_ZERO)/i;

// info MCP TLS 失败错误：保留底层原因与证书错误码
export class McpTlsError extends Error {
  // info 底层证书错误码
  readonly code?: string;

  // info 构造错误并保留原因
  constructor(message: string, options?: { cause?: unknown; code?: string }) {
    super(message, options);
    this.name = 'McpTlsError';
    this.code = options?.code;
  }
}

// info 创建 MCP fetch 的选项
export interface McpFetchOptions extends McpHeaderSources {
  // info 系统根证书与自定义 CA 合并后的列表
  ca?: string[];
  // info 服务器配置源；设置后静态头与鉴权头只发往该源
  configuredOrigin?: string;
  // info 测试注入的 fetch 实现
  fetchImpl?: FetchLike;
  // info 凭据头被互斥丢弃时的回调，仅传头名
  onDroppedCredentialHeaders?: (names: string[]) => void;
}

// info 需要跟随的重定向状态码
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// info 最大重定向跳数
const MAX_REDIRECT_HOPS = 5;

// info 解析 URL 的源标识（失败返回 null）
function resolveRequestOrigin(url: string | URL): string | null {
  try {
    return new URL(String(url)).origin;
  } catch {
    return null;
  }
}

// info 合并当前跳的请求头；跨源时丢弃配置的静态头与鉴权头
function mergeRequestHeaders(
  options: McpFetchOptions,
  init: RequestInit | undefined,
  sameOrigin: boolean,
): ReturnType<typeof mergeMcpHeaders> {
  return mergeMcpHeaders({
    staticHeaders: sameOrigin ? options.staticHeaders : undefined,
    authHeaders: sameOrigin ? options.authHeaders : undefined,
    requestHeaders: headersToRecord(init?.headers),
  });
}

// info 将 HeadersInit 归一化为普通对象
function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries());
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }
  return { ...headers };
}

// info 读取错误链上的证书错误码
function readErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === 'string') return direct;
  return readErrorCode((error as { cause?: unknown }).cause);
}

// info 从 URL 中提取主机信息用于报错
function extractHost(url: string | URL): string {
  try {
    return new URL(String(url)).host;
  } catch {
    return String(url);
  }
}

// info 判断错误是否属于 TLS 证书校验失败
export function isTlsCertificateError(error: unknown): boolean {
  const code = readErrorCode(error);
  if (code && TLS_ERROR_PATTERN.test(code)) return true;
  return error instanceof Error && TLS_ERROR_PATTERN.test(error.message);
}

// info 将证书错误转换为包含主机与配置指引的可读错误
export function toReadableMcpTlsError(error: unknown, url: string | URL): Error {
  if (error instanceof McpTlsError) return error;
  if (!isTlsCertificateError(error)) {
    return error instanceof Error ? error : new Error(String(error));
  }
  const code = readErrorCode(error);
  const reason = error instanceof Error ? error.message : String(error);
  const host = extractHost(url);
  return new McpTlsError(
    `MCP 连接 ${host} 的 TLS 证书校验失败（${code ?? '未知证书错误'}）：${reason}。` +
      '若服务端使用私有 CA，请通过 NODE_EXTRA_CA_CERTS 配置 PEM 证书文件或内容，' +
      '或为该服务器配置 extraCa（PEM 内容或文件路径）。',
    { cause: error, code },
  );
}

// info 分发器缓存上限，超过后淘汰最久未使用的连接池
const DISPATCHER_CACHE_LIMIT = 4;

// info 分发器缓存：相同 CA 列表复用同一连接池，避免重连反复创建 Agent
const dispatcherCache = new Map<string, Dispatcher>();

// info 计算 CA 列表的稳定缓存键
function caCacheKey(ca: string[]): string {
  const hash = createHash('sha256');
  for (const cert of ca) hash.update(cert).update('\n');
  return hash.digest('hex');
}

// info 关闭分发器并忽略关闭失败，避免淘汰路径影响在途请求
function closeDispatcher(dispatcher: Dispatcher): void {
  void dispatcher.close().catch(() => undefined);
}

// info 清理分发器缓存（供测试与证书轮换场景使用）
export function __resetMcpCaDispatcherCache(): void {
  for (const dispatcher of dispatcherCache.values()) {
    closeDispatcher(dispatcher);
  }
  dispatcherCache.clear();
}

// info 创建带自定义 CA 的 undici 分发器；未配置 CA 时返回 undefined
export function createMcpCaDispatcher(ca?: string[]): Dispatcher | undefined {
  if (!ca || ca.length === 0) return undefined;
  const key = caCacheKey(ca);
  const cached = dispatcherCache.get(key);
  if (cached) {
    // info 命中后移到队尾，维持 LRU 顺序
    dispatcherCache.delete(key);
    dispatcherCache.set(key, cached);
    return cached;
  }

  // info 超限时淘汰队首（最久未使用）分发器并关闭
  if (dispatcherCache.size >= DISPATCHER_CACHE_LIMIT) {
    const oldestKey = dispatcherCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = dispatcherCache.get(oldestKey);
      dispatcherCache.delete(oldestKey);
      if (oldest) closeDispatcher(oldest);
    }
  }

  const dispatcher = new Agent({ connect: { ca } });
  dispatcherCache.set(key, dispatcher);
  return dispatcher;
}

// info 创建 MCP fetch：每次请求都合并头策略，HTTPS 请求复用带 CA 的分发器
export function createMcpFetch(options: McpFetchOptions): FetchLike {
  const dispatcher = options.fetchImpl ? undefined : createMcpCaDispatcher(options.ca);
  const injectedFetch = options.fetchImpl;
  // info 已上报的丢弃组合，避免每次请求重复告警
  const reportedDrops = new Set<string>();

  // info 上报被丢弃的凭据头名，不含任何头值
  const reportDropped = (names: string[]): void => {
    if (!options.onDroppedCredentialHeaders || names.length === 0) return;
    const signature = [...names].sort().join('|');
    if (reportedDrops.has(signature)) return;
    reportedDrops.add(signature);
    options.onDroppedCredentialHeaders(names);
  };

  // info 单跳真实发送：注入 fetch 优先，其次带自定义 CA 的分发器，最后系统 fetch
  const send = async (url: string | URL, init: RequestInit): Promise<Response> => {
    try {
      if (injectedFetch) {
        return await injectedFetch(url, init);
      }
      if (dispatcher) {
        const response = await undiciFetch(url, {
          ...init,
          dispatcher,
        } as UndiciRequestInit);
        return response as unknown as Response;
      }
      return await fetch(url, init);
    } catch (error) {
      throw toReadableMcpTlsError(error, url);
    }
  };

  // info 锁源请求：手动跟随重定向，逐跳判断是否可携带配置头
  const fetchOriginLocked = async (
    url: string | URL,
    init: RequestInit | undefined,
    configuredOrigin: string,
  ): Promise<Response> => {
    const method = (init?.method ?? 'GET').toUpperCase();
    let currentUrl: string | URL = url;
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const sameOrigin = resolveRequestOrigin(currentUrl) === configuredOrigin;
      const { headers, droppedCredentialHeaders } = mergeRequestHeaders(
        options,
        init,
        sameOrigin,
      );
      reportDropped(droppedCredentialHeaders);
      const response = await send(currentUrl, {
        ...init,
        headers,
        redirect: 'manual',
      });
      if (!REDIRECT_STATUSES.has(response.status)) return response;
      const location = response.headers.get('Location');
      if (!location) return response;
      // info 重定向响应体不参与业务，先释放读取
      if (typeof response.body?.cancel === 'function') {
        await response.body.cancel().catch(() => undefined);
      }
      // info 非 GET 请求仅跟随保方法重定向，避免 JSON-RPC POST 被静默降级为 GET
      if (method !== 'GET' && response.status !== 307 && response.status !== 308) {
        throw new Error(
          `HTTP ${response.status}: 服务器重定向了 ${method} 请求，已拒绝跟随`,
        );
      }
      currentUrl = new URL(location, currentUrl).href;
    }
    throw new Error(`重定向次数超过上限（> ${MAX_REDIRECT_HOPS}）：${String(url)}`);
  };

  return async (url, init) => {
    if (options.configuredOrigin) {
      return fetchOriginLocked(url, init, options.configuredOrigin);
    }
    const { headers, droppedCredentialHeaders } = mergeRequestHeaders(
      options,
      init,
      true,
    );
    reportDropped(droppedCredentialHeaders);
    return send(url, { ...init, headers });
  };
}
