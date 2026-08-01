// info MCP 源级工具策略
// info 源级控制工具可见性:disabledTools/disabledAutoApproveTools 支持 4 种匹配规则
// info 1. 裸工具名: toolName
// info 2. 工具 ID: toolId
// info 3. 完整限定名: mcp__{serverName}__{toolName}
// info 4. 通配符: mcp__{camelServerName}__*
// info 核心逻辑统一引用自 src/shared/ai/tools/ 共享实现

import type { McpServerConfig } from './types';
import {
  buildMcpWireToolId,
  buildMcpWireWildcard,
  matchesMcpSourceToolRule,
  isMcpToolDisabledBySource,
  isMcpToolForcePromptBySource,
  resolveMcpSourceToolAccess,
} from '../../../../shared/ai/tools/mcpSourcePolicy';
import type { McpPolicyTool } from '../../../../shared/ai/tools/mcpSourcePolicy';
import type { McpSourceToolAccess } from '../../../../shared/ai/tools/mcpSourcePolicy';

// info 重新导出共享类型，保持向后兼容
export type { McpPolicyTool, McpSourceToolAccess };
export {
  buildMcpWireToolId,
  buildMcpWireWildcard,
  matchesMcpSourceToolRule,
  isMcpToolDisabledBySource,
  isMcpToolForcePromptBySource,
  resolveMcpSourceToolAccess,
};

// info 过滤被源级禁用的工具列表
// info 用于 listTools 返回时移除不可见工具
export function filterEnabledTools<T extends McpPolicyTool>(
  server: Pick<McpServerConfig, 'name' | 'disabledTools' | 'disabledAutoApproveTools'>,
  tools: T[],
): T[] {
  return tools.filter((tool) => !isMcpToolDisabledBySource(server, tool));
}
