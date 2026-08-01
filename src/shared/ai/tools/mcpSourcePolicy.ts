// info MCP 源策略工具
// info 与 cherry-studio 的 src/shared/ai/tools/mcpSourcePolicy.ts 对齐
// info 判断 MCP 工具是否被禁用、是否需要审批等

import { buildFunctionCallToolName, toCamelCase } from './mcpToolName';

// info MCP Server 最小接口定义（内联以避免跨进程依赖）
export interface McpServerPolicy {
  // info Server 名称
  name: string;
  // info 禁用的工具列表
  disabledTools?: string[];
  // info 禁用自动审批的工具列表
  disabledAutoApproveTools?: string[];
}

export type McpPolicyTool = {
  id?: string;
  name: string;
};

export type McpSourceToolAccess = {
  enabled: boolean;
  approval: 'auto' | 'prompt';
};

// info 构建 MCP 线工具 ID
export function buildMcpWireToolId(serverName: string, toolName: string): string {
  return buildFunctionCallToolName(serverName, toolName);
}

// info 构建 MCP 线通配符
export function buildMcpWireWildcard(serverName: string): string {
  return `mcp__${toCamelCase(serverName)}__*`;
}

// info 判断工具是否匹配 MCP 源工具规则
export function matchesMcpSourceToolRule(value: string, server: McpServerPolicy, tool: McpPolicyTool): boolean {
  return (
    value === tool.name ||
    value === tool.id ||
    value === buildMcpWireToolId(server.name, tool.name) ||
    value === buildMcpWireWildcard(server.name)
  );
}

// info 判断工具是否被 MCP 源禁用
export function isMcpToolDisabledBySource(server: McpServerPolicy, tool: McpPolicyTool): boolean {
  return server.disabledTools?.some((value) => matchesMcpSourceToolRule(value, server, tool)) ?? false;
}

// info 判断工具是否被 MCP 源强制审批
export function isMcpToolForcePromptBySource(server: McpServerPolicy, tool: McpPolicyTool): boolean {
  return server.disabledAutoApproveTools?.some((value) => matchesMcpSourceToolRule(value, server, tool)) ?? false;
}

// info 解析 MCP 源工具访问权限
export function resolveMcpSourceToolAccess(server: McpServerPolicy, tool: McpPolicyTool): McpSourceToolAccess {
  if (isMcpToolDisabledBySource(server, tool)) {
    return { enabled: false, approval: 'prompt' };
  }
  if (isMcpToolForcePromptBySource(server, tool)) {
    return { enabled: true, approval: 'prompt' };
  }
  return { enabled: true, approval: 'auto' };
}