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
import type {
  McpPrompt,
  McpResource,
  McpTool,
  McpResourceContent,
} from '../mcp/types';

const logger = aiLogger;

// info 转换 McpTool 为 SDK Tool 格式，移除内部字段
// info 清理 id/serverId/serverName/type 四个内部字段，避免向 SDK 泄露
export function toSdkTool(tool: McpTool): SdkTool {
  const sdkTool = { ...tool } as SdkTool &
    Record<'id' | 'serverId' | 'serverName' | 'type', unknown>;
  Reflect.deleteProperty(sdkTool, 'id');
  Reflect.deleteProperty(sdkTool, 'serverId');
  Reflect.deleteProperty(sdkTool, 'serverName');
  Reflect.deleteProperty(sdkTool, 'type');
  return sdkTool;
}

// info 转换 McpResource 为 SDK Resource 格式，移除内部字段
function toSdkResource(resource: McpResource): SdkResource {
  const sdkResource = { ...resource } as SdkResource &
    Record<'serverId' | 'serverName', unknown>;
  Reflect.deleteProperty(sdkResource, 'serverId');
  Reflect.deleteProperty(sdkResource, 'serverName');
  return sdkResource;
}

// info 转换 McpPrompt 为 SDK Prompt 格式，移除内部字段
function toSdkPrompt(prompt: McpPrompt): SdkPrompt {
  const sdkPrompt = { ...prompt } as SdkPrompt &
    Record<'id' | 'serverId' | 'serverName', unknown>;
  Reflect.deleteProperty(sdkPrompt, 'id');
  Reflect.deleteProperty(sdkPrompt, 'serverId');
  Reflect.deleteProperty(sdkPrompt, 'serverName');
  return sdkPrompt;
}

// info 转换资源内容为 SDK ReadResourceResult contents 格式
// info McpResourceContent 同时携带列表元数据和读取负载字段
// info 读取内容块必须折叠为 SDK 的 text-or-blob 联合体
function toSdkResourceContents(
  content: McpResourceContent,
): ReadResourceResult['contents'][number] {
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
export async function createSdkMcpServerInstance(
  mcpId: string,
): Promise<McpServer> {
  const serverConfig = await McpServerStore.getById(mcpId);
  if (!serverConfig) {
    throw new Error(`MCP server not found: ${mcpId}`);
  }

  const sdkServer = new McpServer(
    { name: serverConfig.name, version: '0.1.0' },
    // info listChanged: true 是 SDK 客户端附加重新列表处理器的必要条件
    {
      capabilities: {
        tools: { listChanged: true },
        resources: {},
        prompts: {},
      },
    },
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
      logger.info('[SdkMcpBridge] calling tool', {
        mcpId,
        tool: request.params.name,
      });
      const result = await McpClientRuntime.callTool(
        mcpId,
        request.params.name,
        request.params.arguments,
      );
      return result as CallToolResult;
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to call tool', {
        mcpId,
        tool: request.params.name,
        error,
      });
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
      logger.error('[SdkMcpBridge] failed to read resource', {
        mcpId,
        uri,
        error,
      });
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
      return (await McpClientRuntime.getPrompt({
        serverId: mcpId,
        name,
        args,
      })) as unknown as ServerResult;
    } catch (error) {
      logger.error('[SdkMcpBridge] failed to get prompt', {
        mcpId,
        prompt: name,
        error,
      });
      throw error;
    }
  });

  logger.info(
    `[SdkMcpBridge] Created SDK MCP bridge for "${serverConfig.name}"`,
  );

  // info ============ tools/list_changed 通知订阅 ============
  // info 当 McpClientRuntime 检测到工具列表变更时，向 SDK 发送 tools/list_changed 通知
  // info 使 SDK 可以重新 lists 工具并更新其工具缓存
  let toolsListChangedUnsubscribe: (() => void) | undefined;

  // info 在 oninitialized 后注册订阅（此时 SDK 客户端已准备好接收通知）
  // info 延迟订阅避免泄漏：如果桥接被构建但从未启动查询，不会产生孤儿订阅
  const previousOnInitialized = rawServer.oninitialized;
  rawServer.oninitialized = () => {
    previousOnInitialized?.();

    // info 避免重复订阅
    if (toolsListChangedUnsubscribe) {
      return;
    }

    toolsListChangedUnsubscribe = McpClientRuntime.onToolListChanged(
      (serverId: string) => {
        if (serverId !== mcpId) {
          return;
        }

        logger.info(
          '[SdkMcpBridge] 工具列表变更，发送 tools/list_changed 通知',
          {
            mcpId,
          },
        );

        // info 向 SDK 客户端发送 tools/list_changed 通知
        // info "Not connected" 是发射器分发和传输层关闭之间的预期竞态
        // info 会话正在关闭，无需修复
        rawServer.sendToolListChanged().catch((error: unknown) => {
          const errMsg = error instanceof Error ? error.message : String(error);
          if (errMsg.includes('Not connected')) {
            logger.debug('[SdkMcpBridge] tools/list_changed 与传输层关闭竞态', {
              mcpId,
            });
          } else {
            logger.error('[SdkMcpBridge] 发送 tools/list_changed 通知失败', {
              mcpId,
              error,
            });
          }
        });
      },
    );
  };

  // info 在 onclose 中清理订阅，防止泄漏
  const previousOnClose = rawServer.onclose;
  rawServer.onclose = () => {
    previousOnClose?.();
    if (toolsListChangedUnsubscribe) {
      toolsListChangedUnsubscribe();
      toolsListChangedUnsubscribe = undefined;
    }
  };

  return sdkServer;
}
