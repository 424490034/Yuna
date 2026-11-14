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
  // info 测试注入的 fetch 实现
  fetchImpl?: FetchLike;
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
      '若服务端使用私有 CA，请通过 NODE_EXTRA_CA_CERTS 配置 PEM 证书文件或内容。',
    { cause: error, code },
  );
}

// info 分发器缓存：相同 CA 列表复用同一连接池，避免重连反复创建 Agent
const dispatcherCache = new Map<string, Dispatcher>();

// info 计算 CA 列表的稳定缓存键
function caCacheKey(ca: string[]): string {
  const hash = createHash('sha256');
  for (const cert of ca) hash.update(cert).update('\n');
  return hash.digest('hex');
}

// info 清理分发器缓存（供测试与证书轮换场景使用）
export function __resetMcpCaDispatcherCache(): void {
  dispatcherCache.clear();
}

// info 创建带自定义 CA 的 undici 分发器；未配置 CA 时返回 undefined
export function createMcpCaDispatcher(ca?: string[]): Dispatcher | undefined {
  if (!ca || ca.length === 0) return undefined;
  const key = caCacheKey(ca);
  const cached = dispatcherCache.get(key);
  if (cached) return cached;
  const dispatcher = new Agent({ connect: { ca } });
  dispatcherCache.set(key, dispatcher);
  return dispatcher;
}

// info 创建 MCP fetch：每次请求都合并头策略，HTTPS 请求复用带 CA 的分发器
export function createMcpFetch(options: McpFetchOptions): FetchLike {
  const dispatcher = options.fetchImpl ? undefined : createMcpCaDispatcher(options.ca);
  const injectedFetch = options.fetchImpl;

  return async (url, init) => {
    const requestHeaders = headersToRecord(init?.headers);
    const { headers } = mergeMcpHeaders({
      staticHeaders: options.staticHeaders,
      authHeaders: options.authHeaders,
      requestHeaders,
    });
    const nextInit: RequestInit = { ...init, headers };

    try {
      if (injectedFetch) {
        return await injectedFetch(url, nextInit);
      }
      if (dispatcher) {
        const response = await undiciFetch(url, {
          ...nextInit,
          dispatcher,
        } as UndiciRequestInit);
        return response as unknown as Response;
      }
      return await fetch(url, nextInit);
    } catch (error) {
      throw toReadableMcpTlsError(error, url);
    }
  };
}
