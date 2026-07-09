// info MCP Transport 构建器
// info 根据配置创建 MCP SDK Transport 实例

import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { McpServerConfig } from '../types';
import { BuiltinMcpRegistry } from '../builtins/registry';

// info 构建 stdio Transport
export async function buildStdioTransport(
  config: McpServerConfig,
): Promise<Transport> {
  const command = config.command || 'npx';
  const args = config.args || [];
  const env: Record<string, string> = {};
  // info 合并 process.env，过滤 undefined 值
  for (const key of Object.keys(process.env)) {
    const val = process.env[key];
    if (val !== undefined) {
      env[key] = val;
    }
  }
  if (config.env) {
    for (const [key, val] of Object.entries(config.env)) {
      env[key] = val;
    }
  }

  return new StdioClientTransport({
    command,
    args,
    env,
    stderr: 'pipe',
  });
}

// info 构建 SSE Transport(可选 OAuth authProvider)
export async function buildSseTransport(
  config: McpServerConfig,
  authProvider?: OAuthClientProvider,
): Promise<Transport> {
  const url = new URL(config.baseUrl!);
  const headers = config.headers ? { ...config.headers } : undefined;

  return new SSEClientTransport(url, {
    requestInit: headers ? { headers } : undefined,
    authProvider,
  });
}

// info 构建 Streamable HTTP Transport(可选 OAuth authProvider)
export async function buildStreamableHttpTransport(
  config: McpServerConfig,
  authProvider?: OAuthClientProvider,
): Promise<Transport> {
  const url = new URL(config.baseUrl!);
  const headers = config.headers ? { ...config.headers } : undefined;

  return new StreamableHTTPClientTransport(url, {
    requestInit: headers ? { headers } : undefined,
    authProvider,
  });
}

// info 构建 inMemory Transport(进程内内置 server)
// info transport 已由 BuiltinMcpRegistry 在启动时预创建,此处按 builtinId 注入 client 侧 transport
function buildInMemoryTransport(config: McpServerConfig): Transport {
  const builtinId = config.builtinId;
  if (!builtinId) {
    throw new Error('inMemory 传输缺失 builtinId');
  }
  return BuiltinMcpRegistry.getClientTransport(builtinId);
}

// info 根据配置创建对应的 Transport
export async function createTransport(
  config: McpServerConfig,
): Promise<Transport> {
  switch (config.transport) {
    case 'stdio':
      return buildStdioTransport(config);
    case 'sse':
      return buildSseTransport(config);
    case 'streamableHttp':
      return buildStreamableHttpTransport(config);
    case 'inMemory':
      return buildInMemoryTransport(config);
    default:
      throw new Error(`不支持的传输类型: ${config.transport}`);
  }
}
