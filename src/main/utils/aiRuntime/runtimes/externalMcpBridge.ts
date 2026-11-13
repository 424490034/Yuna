// info 外部 MCP server 进程内桥接：将 McpClientRuntime 管理的外部 server（stdio/sse/http）
// info 以代理 McpServer 形式暴露给 agent 会话（如 DSH 工具桥），全部通信留在主进程内
// info 代理模式：工具 schema 构建时未知，因此不用高层 McpServer.tool()（需 Zod schema），
// info 而是取 sdkServer.server 用 setRequestHandler 注册原始 handler

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  GetPromptRequestSchema,
  type Progress,
  type Tool as SdkTool,
  type Resource as SdkResource,
  type Prompt as SdkPrompt,
  type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js';
import { McpClientRuntime } from '../mcp/McpClientRuntime';
import type {
  McpTool,
  McpResource,
  McpPrompt,
} from '../mcp/types';
import { aiLogger } from '../../logger';

// info 平台缓存条目 → SDK 协议条目：剥离平台内部字段（id/serverId/serverName/type）
function toSdkTool(tool: McpTool): SdkTool {
  const sdkTool = { ...tool } as SdkTool & {
    id: unknown;
    serverId: unknown;
    serverName: unknown;
    type: unknown;
  };
  Reflect.deleteProperty(sdkTool, 'id');
  Reflect.deleteProperty(sdkTool, 'serverId');
  Reflect.deleteProperty(sdkTool, 'serverName');
  Reflect.deleteProperty(sdkTool, 'type');
  return sdkTool;
}

// info 资源条目转换：剥离平台内部字段
function toSdkResource(resource: McpResource): SdkResource {
  const sdkResource = { ...resource } as SdkResource & {
    serverId: unknown;
    serverName: unknown;
  };
  Reflect.deleteProperty(sdkResource, 'serverId');
  Reflect.deleteProperty(sdkResource, 'serverName');
  return sdkResource;
}

// info prompt 条目转换：剥离平台内部字段
function toSdkPrompt(prompt: McpPrompt): SdkPrompt {
  const sdkPrompt = { ...prompt } as SdkPrompt & {
    id: unknown;
    serverId: unknown;
    serverName: unknown;
  };
  Reflect.deleteProperty(sdkPrompt, 'id');
  Reflect.deleteProperty(sdkPrompt, 'serverId');
  Reflect.deleteProperty(sdkPrompt, 'serverName');
  return sdkPrompt;
}

// info 创建外部 server 桥接实例
// info ListTools 只读共享缓存，从不阻塞等待连接（死/慢 server 不拖垮会话启动）
// info 冷缓存返回 [] 并触发非阻塞连接刷新；缓存更新时通过 tools/list_changed 通知 SDK 重新拉取
export function createExternalMcpBridgeServer(
  serverId: string,
  serverName: string,
): McpServer {
  const sdkServer = new McpServer(
    { name: serverName, version: '0.1.0' },
    { capabilities: { tools: { listChanged: true }, resources: {}, prompts: {} } },
  );

  // info 取低层 Server 注册原始 handler（代理下游 schema 未知）
  const rawServer = sdkServer.server;

  // info 订阅共享工具缓存更新：oninitialized 时机订阅（桥构建但未启动时不泄漏订阅），
  // info onclose 时 dispose
  let toolsCacheSubscription: (() => void) | undefined;
  const previousOnInitialized = rawServer.oninitialized;
  rawServer.oninitialized = () => {
    previousOnInitialized?.();
    toolsCacheSubscription ??= McpClientRuntime.onToolsCacheUpdated(
      (updatedServerId) => {
        if (updatedServerId !== serverId) return;
        rawServer.sendToolListChanged().catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          // info "Not connected" 是 teardown 竞态的预期路径，降级为 debug
          if (message.includes('Not connected')) {
            aiLogger.debug(
              `[ExternalMcpBridge] tools/list_changed 与 transport teardown 竞态: ${serverId}`,
            );
          } else {
            aiLogger.warn(
              `[ExternalMcpBridge] 发送 tools/list_changed 失败: ${serverId}`,
              { error: message },
            );
          }
        });
      },
    );
  };
  const previousOnClose = rawServer.onclose;
  rawServer.onclose = () => {
    previousOnClose?.();
    toolsCacheSubscription?.();
    toolsCacheSubscription = undefined;
  };

  // info 列出工具：只读缓存，冷缓存触发非阻塞连接
  rawServer.setRequestHandler(ListToolsRequestSchema, async () => {
    const tools = McpClientRuntime.listToolsFromCache(serverId);
    if (tools.length === 0) {
      const info = McpClientRuntime.getRuntimeInfo(serverId);
      if (info.status === 'disconnected' || info.status === 'error') {
        // info 非阻塞连接：不等待，连接成功后缓存更新会触发 tools/list_changed
        void McpClientRuntime.connect(serverId).catch((error) => {
          aiLogger.warn(
            `[ExternalMcpBridge] 后台连接外部 server 失败: ${serverId}`,
            { error: String(error) },
          );
        });
      }
    }
    return { tools: tools.map(toSdkTool) };
  });

  // info 调用工具：透传 AbortSignal 与进度
  rawServer.setRequestHandler(
    CallToolRequestSchema,
    async (request, extra) => {
      const progressToken = request.params._meta?.progressToken;
      const onProgress =
        progressToken === undefined
          ? undefined
          : (progress: Progress) => {
              extra
                .sendNotification({
                  method: 'notifications/progress',
                  params: { ...progress, progressToken },
                })
                .catch(() => {
                  // info 进度通知丢弃可接受（transport 竞态）
                });
            };
      try {
        const result = await McpClientRuntime.callTool(
          serverId,
          request.params.name,
          request.params.arguments,
          undefined,
          onProgress
            ? (ratio) => onProgress({ progress: ratio, total: 1 })
            : undefined,
        );
        return result as unknown as CallToolResult;
      } catch (error) {
        if (extra.signal?.aborted) {
          aiLogger.debug(
            `[ExternalMcpBridge] 工具调用被取消: ${serverId}/${request.params.name}`,
          );
        } else {
          aiLogger.error(
            `[ExternalMcpBridge] 工具调用失败: ${serverId}/${request.params.name}`,
            { error: String(error) },
          );
        }
        throw error;
      }
    },
  );

  // info 资源与 prompt：尽力而为的代理（下游不支持时返回空集合）
  rawServer.setRequestHandler(ListResourcesRequestSchema, async () => {
    try {
      const resources = await McpClientRuntime.listDiscoveredResources(serverId);
      return { resources: resources.map(toSdkResource) };
    } catch {
      return { resources: [] };
    }
  });

  rawServer.setRequestHandler(
    ListResourceTemplatesRequestSchema,
    async () => ({ resourceTemplates: [] }),
  );

  rawServer.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    throw new Error(
      `资源读取暂未代理: ${request.params.uri}（server: ${serverId}）`,
    );
  });

  rawServer.setRequestHandler(ListPromptsRequestSchema, async () => {
    try {
      const prompts = await McpClientRuntime.listDiscoveredPrompts(serverId);
      return { prompts: prompts.map(toSdkPrompt) };
    } catch {
      return { prompts: [] };
    }
  });

  rawServer.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const prompt = await McpClientRuntime.getPrompt({
      serverId,
      name: request.params.name,
      args: request.params.arguments,
    });
    return { messages: prompt.messages };
  });

  return sdkServer;
}
