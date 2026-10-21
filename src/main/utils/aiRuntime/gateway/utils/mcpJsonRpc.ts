// info MCP JSON-RPC 代理：把网关收到的 MCP 请求映射到本机已连接的 MCP server 运行时
// info 纯函数式映射（运行时能力由依赖注入），便于单测覆盖协议分支

// info MCP 协议版本兜底（客户端未声明时使用）
const DEFAULT_PROTOCOL_VERSION = '2024-11-05'

// info 网关代理对外声明的实现信息
export const MCP_PROXY_SERVER_INFO = {
  name: 'yuna-gateway',
  version: '1.0.0',
} as const

// info JSON-RPC 请求形状
export interface McpJsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: unknown
}

// info 代理依赖（MCP 运行时能力）
export interface McpProxyDeps {
  // info 列出该 server 的工具
  listTools: (
    serverId: string,
  ) => Promise<Array<{ name: string; description?: string; inputSchema: Record<string, unknown> }>>
  // info 调用该 server 的工具
  callTool: (
    serverId: string,
    toolName: string,
    args: unknown,
  ) => Promise<{ content: unknown[]; isError?: boolean }>
}

// info 代理处理结果（status 用于 HTTP 状态码，body 为 null 表示通知无需响应体）
export interface McpProxyResult {
  status: number
  body: unknown | null
}

/** 判断请求体是否为合法 JSON-RPC 2.0 请求 */
export function isMcpJsonRpcRequest(value: unknown): value is McpJsonRpcRequest {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<McpJsonRpcRequest>
  return candidate.jsonrpc === '2.0' && typeof candidate.method === 'string' && candidate.method.length > 0
}

// info 构造 JSON-RPC 错误响应
function jsonRpcError(id: unknown, code: number, message: string): unknown {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code, message },
  }
}

// info 构造 JSON-RPC 成功响应
function jsonRpcResult(id: unknown, result: unknown): unknown {
  return { jsonrpc: '2.0', id: id ?? null, result }
}

// info 读取 params.tools/call 的工具名
function readToolCallParams(params: unknown): { name: string; args: unknown } | null {
  if (!params || typeof params !== 'object') return null
  const candidate = params as { name?: unknown; arguments?: unknown }
  if (typeof candidate.name !== 'string' || !candidate.name) return null
  return { name: candidate.name, args: candidate.arguments ?? {} }
}

// info 读取客户端声明的协议版本
function readProtocolVersion(params: unknown): string {
  if (!params || typeof params !== 'object') return DEFAULT_PROTOCOL_VERSION
  const candidate = params as { protocolVersion?: unknown }
  return typeof candidate.protocolVersion === 'string' && candidate.protocolVersion
    ? candidate.protocolVersion
    : DEFAULT_PROTOCOL_VERSION
}

/**
 * 处理一条 MCP JSON-RPC 请求。
 * 支持 initialize / notifications/initialized / ping / tools/list / tools/call，
 * 其余方法返回 -32601（Method not found）。
 */
export async function handleMcpJsonRpc(
  serverId: string,
  payload: unknown,
  deps: McpProxyDeps,
): Promise<McpProxyResult> {
  if (!isMcpJsonRpcRequest(payload)) {
    return { status: 400, body: jsonRpcError(null, -32700, 'Parse error') }
  }

  const { id, method, params } = payload
  const isNotification = id === undefined

  switch (method) {
    case 'initialize':
      return {
        status: 200,
        body: jsonRpcResult(id, {
          protocolVersion: readProtocolVersion(params),
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_PROXY_SERVER_INFO,
        }),
      }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      // info 通知类请求无响应体（HTTP 202）
      return { status: 202, body: null }
    case 'ping':
      return { status: 200, body: jsonRpcResult(id, {}) }
    case 'tools/list': {
      const tools = await deps.listTools(serverId)
      return {
        status: 200,
        body: jsonRpcResult(id, {
          tools: tools.map((tool) => ({
            name: tool.name,
            description: tool.description ?? '',
            inputSchema: tool.inputSchema,
          })),
        }),
      }
    }
    case 'tools/call': {
      const call = readToolCallParams(params)
      if (!call) {
        return {
          status: 200,
          body: jsonRpcError(isNotification ? null : id, -32602, 'Invalid params: tool name required'),
        }
      }
      const result = await deps.callTool(serverId, call.name, call.args)
      const content = Array.isArray(result.content) ? result.content : []
      return {
        status: 200,
        body: jsonRpcResult(id, {
          content,
          ...(result.isError === true ? { isError: true } : {}),
        }),
      }
    }
    default:
      return {
        status: 200,
        body: jsonRpcError(isNotification ? null : id, -32601, `Method not found: ${method}`),
      }
  }
}
