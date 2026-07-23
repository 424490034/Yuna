# Task 4: MCP 桥接层

## 任务描述

创建 `createSdkMcpServerInstance.ts` 文件，将 yuan-platform 的 MCP 客户端运行时适配为 Claude Agent SDK 兼容的 `McpServer` 实例。

## 目标文件

`src/main/utils/aiRuntime/mcp-bridge/createSdkMcpServerInstance.ts`

## 实现方式

参考 cherry-studio 的 `createSdkMcpServerInstance.ts`，但适配到 yuan-platform 的 MCP 架构。

## 关键 API

yuan-platform 的 MCP 服务（`src/main/utils/aiRuntime/mcp/`）：

- `McpClientRuntime` — 单例，管理所有 MCP 客户端连接
  - `getRuntimeInfo(serverId)` → `McpServerRuntimeInfo`（含 `tools` 数组）
  - `callTool(serverId, toolName, args)` → `McpCallToolResponse`
  - `listDiscoveredResources(serverId)` → `McpResource[]`
  - `readResource(serverId, uri)` → `McpResourceContent`
  - `listDiscoveredPrompts(serverId)` → `McpPrompt[]`
  - `getPrompt(serverId, name, args?)` → `McpPromptContent`

- `McpServerStore` — 存储层（`src/main/utils/nodeServer/store/ai/mcp`）
  - `getById(serverId)` → `McpServerConfig | null`

## 需要创建的文件

### 1. `src/main/utils/aiRuntime/mcp-bridge/createSdkMcpServerInstance.ts`

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { McpClientRuntime } from '../mcp/McpClientRuntime'
import { McpServerStore } from '../../nodeServer/store/ai/mcp'

// 转换 McpTool 为 SDK 工具格式（删除元数据字段）
function toSdkTool(tool) {
  const { id, serverId, serverName, type, ...sdkTool } = tool
  return sdkTool
}

// 创建 SDK MCP 服务器实例
export function createSdkMcpServerInstance(mcpId: string): McpServer {
  // 创建 SDK McpServer（工具列表变更通知能力）
  const sdkServer = new McpServer(
    { name: mcpId, version: '0.1.0' },
    { capabilities: { tools: { listChanged: true }, resources: {}, prompts: {} } }
  )

  const rawServer = sdkServer.server

  // ListTools — 从 McpClientRuntime 获取已缓存的工具列表
  rawServer.setRequestHandler(ListToolsRequestSchema, async () => {
    const runtime = McpClientRuntime.getRuntimeInfo(mcpId)
    const tools = (runtime.tools || []).map(toSdkTool)
    return { tools }
  })

  // CallTool — 转发到 McpClientRuntime.callTool
  rawServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await McpClientRuntime.callTool(
      mcpId,
      request.params.name,
      request.params.arguments
    )
    return result as CallToolResult
  })

  // ListResources — 从 McpClientRuntime 获取资源
  rawServer.setRequestHandler(ListResourcesRequestSchema, async () => {
    const resources = await McpClientRuntime.listDiscoveredResources(mcpId)
    return { resources }
  })

  // ListResourceTemplates — 返回空（暂不支持模板）
  rawServer.setRequestHandler(ListResourceTemplatesRequestSchema, async () => {
    return { resourceTemplates: [] }
  })

  // ReadResource — 转发到 McpClientRuntime.readResource
  rawServer.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const content = await McpClientRuntime.readResource(mcpId, request.params.uri)
    return { contents: [content] }
  })

  // ListPrompts — 从 McpClientRuntime 获取提示模板
  rawServer.setRequestHandler(ListPromptsRequestSchema, async () => {
    const prompts = await McpClientRuntime.listDiscoveredPrompts(mcpId)
    return { prompts }
  })

  // GetPrompt — 转发到 McpClientRuntime.getPrompt
  rawServer.setRequestHandler(GetPromptRequestSchema, async (request) => {
    return await McpClientRuntime.getPrompt(mcpId, request.params.name, request.params.arguments)
  })

  return sdkServer
}
```

## 接口说明

| 源 (cherry-studio) | 对应 (yuan-platform) | 说明 |
|---|---|---|
| `application.get('McpCatalogService').listTools()` | `McpClientRuntime.getRuntimeInfo().tools` | 工具列表 |
| `application.get('McpRuntimeService').callTool()` | `McpClientRuntime.callTool()` | 工具调用 |
| `application.get('McpCatalogService').listResources()` | `McpClientRuntime.listDiscoveredResources()` | 资源列表 |
| `application.get('McpRuntimeService').getResource()` | `McpClientRuntime.readResource()` | 读取资源 |
| `application.get('McpCatalogService').listPrompts()` | `McpClientRuntime.listDiscoveredPrompts()` | 提示列表 |
| `application.get('McpRuntimeService').getPrompt()` | `McpClientRuntime.getPrompt()` | 获取提示 |
| `McpServerService.findByIdOrName()` | `McpServerStore.getById()` | 配置查询 |

## 不实现

- 工具列表变更通知（`tools/list_changed`）— 简化实现，暂不处理缓存更新通知
- 测试文件

## 验证

运行 `npx tsc --noEmit --pretty 2>&1 | Select-String -Pattern "error TS"` 确认无类型错误