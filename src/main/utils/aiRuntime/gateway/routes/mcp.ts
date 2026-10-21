// info 网关 MCP 代理路由：把本机已连接的 MCP server 以列表/详情/JSON-RPC 形式暴露给外部 CLI
// info 仅回环可达（由 app 级来源守卫保证），鉴权复用 /v1 守卫

import { Elysia } from 'elysia'

import {
  getMcpList,
  listMcpTools,
  getMcpRuntimeInfo,
} from '../../mcp/McpService'
import { McpClientRuntime } from '../../mcp/McpClientRuntime'
import { handleMcpJsonRpc } from '../utils/mcpJsonRpc'

// info 构造对外访问地址（origin 取自请求，保证端口变化时仍正确）
function buildProxyUrl(origin: string, serverId: string): string {
  return `${origin}/v1/mcps/${encodeURIComponent(serverId)}/mcp`
}

// info MCP 代理依赖实现：直接读取本机 MCP 运行时
const mcpProxyDeps = {
  listTools: async (serverId: string) =>
    (await listMcpTools(serverId)).map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    })),
  callTool: async (serverId: string, toolName: string, args: unknown) => {
    const result = await McpClientRuntime.callTool(serverId, toolName, args)
    return {
      content: result.content as unknown[],
      isError: result.isError,
    }
  },
}

/** /v1/mcps 路由组 */
export const mcpRoutes = new Elysia({ prefix: '/mcps' })
  .get('/', async ({ request }) => {
    const origin = new URL(request.url).origin
    const { servers, runtimes } = await getMcpList()
    return {
      servers: servers.map((server) => ({
        id: server.id,
        name: server.name,
        url: buildProxyUrl(origin, server.id),
        status: runtimes[server.id]?.status ?? 'unknown',
      })),
    }
  })
  .get('/:serverId', async ({ params, status, request }) => {
    const origin = new URL(request.url).origin
    const { servers } = await getMcpList()
    const server = servers.find((item) => item.id === params.serverId)
    if (!server) {
      return status(404, {
        error: { message: `MCP server not found: ${params.serverId}`, type: 'invalid_request_error' },
      })
    }
    // info 工具列表来自运行时缓存；server 未连接时返回空列表而非报错
    const tools = await listMcpTools(params.serverId).catch(() => [])
    return {
      id: server.id,
      name: server.name,
      url: buildProxyUrl(origin, server.id),
      runtime: getMcpRuntimeInfo(params.serverId),
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema,
      })),
    }
  })
  .post('/:serverId/mcp', async ({ params, body, status }) => {
    const result = await handleMcpJsonRpc(params.serverId, body, mcpProxyDeps)
    if (result.body === null) {
      // info 通知类请求：无响应体
      return status(result.status as 202, undefined)
    }
    return status(result.status as 200 | 400, result.body)
  })
