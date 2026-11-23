// info 构造远程 MCP 上游的 fetch：复用既有请求头优先级与自定义 CA 能力
// info 配置头只发往服务器自身源；协议版本头由上游生成，配置中同名头被剥离

import type { McpRemoteSpec } from './contract';
import { createMcpFetch } from '../mcpHttpFetchCore';
import { splitConfiguredHeaders } from '../mcpHttpHeadersCore';

// info 远程 fetch 形状
export type RemoteFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

// info 大小写不敏感移除指定头
function withoutHeader(headers: Record<string, string>, name: string): Record<string, string> {
  const lower = name.toLowerCase();
  const result: Record<string, string> = {};
  for (const key in headers) {
    if (key.toLowerCase() !== lower) result[key] = headers[key];
  }
  return result;
}

// info 按 spec 创建远程 fetch
export function createRemoteFetch(spec: McpRemoteSpec): RemoteFetch {
  const headers = withoutHeader(spec.headers, 'MCP-Protocol-Version');
  const { staticHeaders, authHeaders } = splitConfiguredHeaders(headers);
  const configuredOrigin = spec.headerPolicy === 'origin-locked' ? new URL(spec.url).origin : undefined;
  return createMcpFetch({ staticHeaders, authHeaders, configuredOrigin });
}
