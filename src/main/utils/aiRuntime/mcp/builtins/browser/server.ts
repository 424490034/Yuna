// info 浏览器 MCP Server - 服务器类
// info 封装 McpServer 实例,管理工具注册和请求路由

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';

import type { IBrowserController } from './types';
import { toolDefinitions, toolHandlers } from './tools/registry';

// info 浏览器 MCP Server
export class BrowserServer {
  // info MCP Server 实例
  public readonly mcpServer: McpServer;
  // info 浏览器控制器
  private controller: IBrowserController;

  // info 获取底层 Server 实例(供 InMemoryTransport 连接)
  public get server(): Server {
    return this.mcpServer.server;
  }

  constructor(controller: IBrowserController) {
    this.controller = controller;

    // info 创建 McpServer 实例
    this.mcpServer = new McpServer(
      {
        name: 'browser',
        version: '1.0.0',
      },
      {
        capabilities: {
          resources: {},
          tools: {},
        },
      },
    );

    // info 注册 ListTools 处理器
    this.mcpServer.server.setRequestHandler(
      ListToolsRequestSchema,
      async () => {
        return {
          tools: toolDefinitions,
        };
      },
    );

    // info 注册 CallTool 处理器
    this.mcpServer.server.setRequestHandler(
      CallToolRequestSchema,
      async (request) => {
        const { name, arguments: args } = request.params;
        const handler = toolHandlers[name];
        if (!handler) {
          throw new Error(`未知工具: ${name}`);
        }
        // info 返回结果与 MCP SDK ServerResult 兼容
        return handler(
          this.controller,
          args as Record<string, unknown>,
        ) as unknown as {
          content: Array<{
            type: string;
            text?: string;
            data?: string;
            mimeType?: string;
          }>;
          isError?: boolean;
        };
      },
    );

    // info MCP Server 连接关闭时自动清理浏览器控制器
    // info 由 McpClientRuntime.onStop() → client.close() 触发
    this.server.onclose = () => {
      void this.controller.reset();
    };
  }
}
