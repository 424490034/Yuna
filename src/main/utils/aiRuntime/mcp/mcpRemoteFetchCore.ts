// info MCP 远程 transport 的 fetch 工厂
// info 将服务器配置头与自定义 CA 装配为请求级 fetch，供 SSE 与 Streamable HTTP 复用

import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import { aiLogger } from '../../logger';
import type { McpServerConfig } from './types';
import { describeMcpHeaderNames, splitConfiguredHeaders } from './mcpHttpHeadersCore';
import { createMcpFetch } from './mcpHttpFetchCore';
import { mergeCaWithSystemRoots, resolveMcpExtraCa } from './mcpExtraCaCore';

// info 根据服务器配置创建带请求头策略与自定义 CA 的 fetch
// info 非法 CA 会直接抛出可读错误，禁止静默退回系统根证书
export function createConfiguredMcpFetch(config: McpServerConfig): FetchLike {
  const { staticHeaders, authHeaders } = splitConfiguredHeaders(config.headers);
  const extraCa = resolveMcpExtraCa();
  const ca = mergeCaWithSystemRoots(extraCa?.pem);

  if (Object.keys(staticHeaders).length + Object.keys(authHeaders).length > 0) {
    // info 日志仅记录头名，避免凭据值写入日志
    aiLogger.debug('[McpTransport] 请求头策略已启用', {
      headerNames: describeMcpHeaderNames({ ...staticHeaders, ...authHeaders }),
    });
  }

  return createMcpFetch({ staticHeaders, authHeaders, ca });
}
