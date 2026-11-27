// info legacy 数据面：把 MCP 操作委托给既有 McpClientRuntime
// info 用于 builtin/inMemory、未信任 stdio、远程 OAuth 以及 host 失败回退

import { McpClientRuntime } from '../McpClientRuntime';
import type {
  McpCallToolResponse,
  McpPrompt,
  McpPromptContent,
  McpResource,
  McpResourceContent,
  McpServerConfig,
  McpTool,
} from '../types';
import type { McpDataPlaneCallOptions } from './types';

// info 生成工具调用 id
function callIdOf(options?: McpDataPlaneCallOptions): string {
  return options?.toolCallId ?? `mcp-plane-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// info legacy 的 discover：确保连接后合成一份 modern discover 结构
export async function legacyDiscover(config: McpServerConfig): Promise<Record<string, unknown>> {
  const info = await McpClientRuntime.connect(config.id);
  if (info.status !== 'connected') {
    throw new Error(info.error ?? `MCP server "${config.name}" 连接失败`);
  }
  return {
    resultType: 'complete',
    supportedVersions: ['2026-07-28'],
    capabilities: {},
    _meta: { 'io.modelcontextprotocol/serverInfo': { name: config.name, version: info.version ?? 'unknown' } },
  };
}

// info 列出工具（读运行时缓存，不发起实时请求）
export function legacyListTools(config: McpServerConfig): Promise<McpTool[]> {
  return Promise.resolve(McpClientRuntime.getTools(config.id));
}

// info 调用工具：先等待就绪，再按 legacy 栈调用
export async function legacyCallTool(
  config: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  options?: McpDataPlaneCallOptions,
): Promise<McpCallToolResponse> {
  options?.signal?.throwIfAborted();
  await McpClientRuntime.waitForReady(config.id);
  options?.signal?.throwIfAborted();
  return McpClientRuntime.callTool(config.id, toolName, args, callIdOf(options));
}

// info 列出资源
export function legacyListResources(config: McpServerConfig): Promise<McpResource[]> {
  return McpClientRuntime.listDiscoveredResources(config.id);
}

// info 读取资源
export function legacyReadResource(
  config: McpServerConfig,
  uri: string,
  options?: McpDataPlaneCallOptions,
): Promise<McpResourceContent> {
  return McpClientRuntime.readResource(config.id, uri, options?.signal ? { signal: options.signal } : undefined);
}

// info 列出提示模板
export function legacyListPrompts(config: McpServerConfig): Promise<McpPrompt[]> {
  return McpClientRuntime.listDiscoveredPrompts(config.id);
}

// info 获取提示模板内容
export function legacyGetPrompt(
  config: McpServerConfig,
  name: string,
  args: Record<string, string>,
): Promise<McpPromptContent> {
  return McpClientRuntime.getPrompt({ serverId: config.id, name, args });
}
