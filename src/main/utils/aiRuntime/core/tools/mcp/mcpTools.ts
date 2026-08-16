// info MCP 工具命名与归属工具函数
// info 运行时 MCP 工具注册由 mcp/McpToolAdapter 负责（registerMcpTools / syncMcpToolsToRegistry）
// info 本模块仅保留通用命名工具：buildToolName / isMcpToolForServer
// info 其余重复实现（buildMcpToolEntry / syncMcpToolsToRegistry 等）已移除

// info MCP 工具名长度上限(Anthropic function name 限制)
const MCP_TOOL_NAME_MAX_LENGTH = 63;

// info FNV-1a 32bit hash,用于工具名截断后去重
function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// info 构建完整的工具名: mcp__<serverName>__<toolName>
// info 超出 63 字符时截断主体并附加 hash 避免碰撞
export function buildToolName(serverName: string, toolName: string): string {
  const safeServerName = serverName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeToolName = toolName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const raw = `mcp__${safeServerName}__${safeToolName}`;
  if (raw.length <= MCP_TOOL_NAME_MAX_LENGTH) return raw;

  // info 截断主体,保留 server 名完整,用 hash 去重
  const hash = fnv1a(raw).toString(36).slice(0, 6);
  const prefix = `mcp__${safeServerName}__`;
  const maxBody = MCP_TOOL_NAME_MAX_LENGTH - prefix.length - hash.length - 1;
  return `${prefix}${safeToolName.slice(0, maxBody)}_${hash}`;
}

// info 判断给定工具名是否属于某 server(基于 mcp__<serverName>__ 前缀)
export function isMcpToolForServer(
  toolName: string,
  serverName: string,
): boolean {
  const safeServerName = serverName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return toolName.startsWith(`mcp__${safeServerName}__`);
}
