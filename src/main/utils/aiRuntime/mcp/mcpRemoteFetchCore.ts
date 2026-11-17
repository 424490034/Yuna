// info MCP 远程 transport 的 fetch 工厂
// info 将服务器配置头与自定义 CA 装配为请求级 fetch，供 SSE 与 Streamable HTTP 复用

import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import { aiLogger } from '../../logger';
import type { McpServerConfig } from './types';
import { describeMcpHeaderNames, splitConfiguredHeaders } from './mcpHttpHeadersCore';
import { createMcpFetch } from './mcpHttpFetchCore';
import {
  mergeCaWithSystemRoots,
  normalizeMcpExtraCaInput,
  resolveMcpExtraCa,
} from './mcpExtraCaCore';

// info 解析服务器源标识（URL 非法时不锁源）
function resolveConfiguredOrigin(baseUrl?: string): string | undefined {
  if (!baseUrl) return undefined;
  try {
    return new URL(baseUrl).origin;
  } catch {
    return undefined;
  }
}

// info 根据服务器配置创建带请求头策略与自定义 CA 的 fetch
// info 服务器 extraCa 优先，其次读取环境变量；非法 CA 直接抛出可读错误
export function createConfiguredMcpFetch(config: McpServerConfig): FetchLike {
  const { staticHeaders, authHeaders } = splitConfiguredHeaders(config.headers);
  const extraCa = resolveMcpExtraCa(normalizeMcpExtraCaInput(config.extraCa));
  const ca = mergeCaWithSystemRoots(extraCa?.pem);
  // info 配置头只发往服务器自身源；OAuth 发现、令牌端点与跨源重定向不得携带
  const configuredOrigin = resolveConfiguredOrigin(config.baseUrl);

  if (Object.keys(staticHeaders).length + Object.keys(authHeaders).length > 0) {
    // info 日志仅记录头名，避免凭据值写入日志
    aiLogger.debug('[McpTransport] 请求头策略已启用', {
      headerNames: describeMcpHeaderNames({ ...staticHeaders, ...authHeaders }),
      originLocked: configuredOrigin !== undefined,
    });
  }

  return createMcpFetch({
    staticHeaders,
    authHeaders,
    ca,
    configuredOrigin,
    // info 凭据头被互斥丢弃时仅记录头名，保证可观测且不泄露值
    onDroppedCredentialHeaders: (headerNames) => {
      aiLogger.warn('[McpTransport] 凭据头互斥已丢弃低优先级头', { headerNames });
    },
  });
}
