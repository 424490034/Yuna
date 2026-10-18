// info MCP 工具命名与归属工具函数
// info 运行时 MCP 工具注册由 mcp/McpToolAdapter 负责（registerMcpTools / syncMcpToolsToRegistry）
// info 本模块仅保留通用命名工具：buildToolName（legacy 双下划线）/ isMcpToolForServer
// info 单下划线 mint 与别名解析在 mcpToolsCore；此处 re-export 供调用方单点引入
// info 其余重复实现（buildMcpToolEntry / syncMcpToolsToRegistry 等）已移除

export {
  buildToolName,
  isMcpToolForServer,
  createMcpToolName,
  createLegacyMcpToolName,
  canonicalMcpToolNameCandidates,
  resolveMcpToolAlias,
  sortMcpToolsByName,
} from './mcpToolsCore';
