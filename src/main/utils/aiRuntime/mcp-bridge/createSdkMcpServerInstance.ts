// info MCP SDK 桥接层
// info 创建一个 McpServer 实例，将请求代理到已有的 MCP 客户端运行时

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type {
  CallToolResult,
  Prompt as SdkPrompt,
  ReadResourceResult,
  Resource as SdkResource,
  ServerResult,
  Tool as SdkTool,
} from '@modelcontextprotocol/sdk/types.js';
import { McpClientRuntime } from '../mcp/McpClientRuntime';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { aiLogger } from '../../logger';
import type { McpPrompt, McpResource, McpTool, McpResourceContent } from '../mcp/types';

const logger = aiLogger;

// info 转换 McpTool 为 SDK Tool 格式，移除内部字段
function toSdkTool(tool: McpTool): SdkTool {
  const sdkTool = { ...tool } as SdkTool & Record<'serverId' | 'serverName', unknown>;
  Reflect.deleteProperty(sdkTool, 'serverId');
  Reflect.deleteProperty(sdkTool, 'serverName');
  return sdkTool;
}

// info 转换 McpResource 为 SDK Resource 格式，移除内部字段
function toSdkResource(resource: McpResource): SdkResource {
  const sdkResource = { ...resource } as SdkResource & Record<'serverId' | 'serverName', unknown>;
  Reflect.deleteProperty(sdkResource, 'serverId');
  Reflect.deleteProperty(sdkResource, 'serverName');
  return sdkResource;
}

// info 转换 McpPrompt 为 SDK Prompt 格式，移除内部字段
function toSdkPrompt(prompt: McpPrompt): SdkPrompt {
  const sdkPrompt = { ...prompt } as SdkPrompt & Record<'id' | 'serverId' | 'serverName', unknown>;
  Reflect.deleteProperty(sdkPrompt, 'id');
  Reflect.deleteProperty(sdkPrompt, 'serverId');
  Reflect.deleteProperty(sdkPrompt, 'serverName');
  return sdkPrompt;
}

// info 转换资源内容为 SDK ReadResourceResult contents 格式
// info McpResourceContent 同时携带列表元数据和读取负载字段
// info 读取内容块必须折叠为 SDK 的 text-or-blob 联合体
function toSdkResourceContents(content: McpResourceContent): ReadResourceResult['contents'][number] {
  const base: { uri: string; mimeType?: string } = { uri: content.uri };
  if (content.mimeType) base.mimeType = content.mimeType;
  if (typeof content.text === 'string') return { ...base, text: content.text };
  if (typeof content.blob === 'string') return { ...base, blob: content.blob };
  // 既无 text 也无 blob 时以空文本表示
  return { ...base, text: '' };
}

/**
 * 创建一个 McpServer 实例，作为进程内桥接层，
 * 将工具/资源/提示的列表和调用请求代理到已有的 MCP 运行时。
 */
export async function createSdkMcpServerInstance(mcpId: string): Promise<McpServer> {
  const serverConfig = await McpServerStore.getById(mcpId);
  if (!serverConfig) {
    throw new Error(`MCP server not found: ${mcpId}`);
  }

  const sdkServer = new McpServer(
    { name: serverConfig.name, version: '0.1.0' },
    { capabilities: { tools: {}, resources: {}, prompts: {} } },
  );

  // info 使用底层 Server 设置原始请求处理器
  // info 高层 McpServer.tool() API 需要预先声明 Zod schema，不适用于代理场景
  const rawServer = sdkServer.server;

  // info 工具列表处理器
  rawServer.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      logger.info('[SdkMcpBridge] listing tools', { mcpId });
      const runtimeInfo = McpClientRuntime.getRuntimeInfo(mcpId);
      return {
        tools: (runtimeInfo.tools || []).map(toSdkTool),
      };
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to list tools', { mcpId, error });
      throw error;
    }
  });

  // info 工具调用处理器
  rawServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    try {
      logger.info('[SdkMcpBridge] calling tool', { mcpId, tool: request.params.name });
      const result = await McpClientRuntime.callTool(mcpId, request.params.name, request.params.arguments);
      return result as CallToolResult;
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to call tool', { mcpId, tool: request.params.name, error });
      throw error;
    }
  });

  // info 资源列表处理器
  rawServer.setRequestHandler(ListResourcesRequestSchema, async () => {
    try {
      logger.info('[SdkMcpBridge] listing resources', { mcpId });
      const resources = await McpClientRuntime.listDiscoveredResources(mcpId);
      return {
        resources: resources.map(toSdkResource),
      };
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to list resources', { mcpId, error });
      throw error;
    }
  });

  // info 资源模板列表处理器（简化实现，返回空数组）
  rawServer.setRequestHandler(ListResourceTemplatesRequestSchema, async () => {
    return { resourceTemplates: [] };
  });

  // info 资源读取处理器
  rawServer.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const { uri } = request.params;
    try {
      logger.info('[SdkMcpBridge] reading resource', { mcpId, uri });
      const content = await McpClientRuntime.readResource(mcpId, uri);
      return {
        contents: [toSdkResourceContents(content)],
      };
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to read resource', { mcpId, uri, error });
      throw error;
    }
  });

  // info 提示列表处理器
  rawServer.setRequestHandler(ListPromptsRequestSchema, async () => {
    try {
      logger.info('[SdkMcpBridge] listing prompts', { mcpId });
      const prompts = await McpClientRuntime.listDiscoveredPrompts(mcpId);
      return {
        prompts: prompts.map(toSdkPrompt),
      };
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to list prompts', { mcpId, error });
      throw error;
    }
  });

  // info 获取提示处理器
  rawServer.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
      logger.info('[SdkMcpBridge] getting prompt', { mcpId, prompt: name });
      return await McpClientRuntime.getPrompt(mcpId, name, args) as unknown as ServerResult;
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to get prompt', { mcpId, prompt: name, error });
      throw error;
    }
  });

  logger.info(`[SdkMcpBridge] Created SDK MCP bridge for "${serverConfig.name}"`);
  return sdkServer;
}