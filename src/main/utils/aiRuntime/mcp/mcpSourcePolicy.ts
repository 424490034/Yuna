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
import type { McpPolicyTool, McpServerPolicy } from '../../../../shared/ai/tools/mcpSourcePolicy';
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

// info IDE agent 侧 MCP 工具曝光决策
export interface IdeMcpToolExposure {
  // info 是否注入 IDE 工具集（false = 该工具对 agent 完全不可见）
  inject: boolean;
  // info 调用时是否需要用户审批
  requiresApproval: boolean;
}

// info 解析 IDE agent 侧 MCP 工具曝光决策
// info 授权口径：设置页「启用」即用户显式授权——启用的 server 由洋葱圈快照读出（禁用者已在
// info excludedServerIds 被排除、根本不在候选里），故启用即注入且直接放行，不再逐次审批
// info 例外一：源级 disabledTools 命中 → 不注入（工具级显式禁用，最具体信号优先）
// info 例外二：源级 disabledAutoApproveTools 命中 → 注入但调用时审批（工具级「必须审批」硬规则）
export function resolveIdeMcpToolExposure(
  server: McpServerPolicy,
  tool: McpPolicyTool,
): IdeMcpToolExposure {
  const access = resolveMcpSourceToolAccess(server, tool);
  if (!access.enabled) {
    return { inject: false, requiresApproval: false };
  }
  return { inject: true, requiresApproval: access.approval === 'prompt' };
}

// info ─── 发现制策略层（#15）导出面 ───
// info 多源直连发现/suppress 名单/装配决策/待确认数据面由 mcpSourceDiscovery 承载，
// info 本文件保持源级工具策略职责，导出仅供策略消费方统一从 mcpSourcePolicy 引入
export {
  aggregateDiscoveredSources,
  buildPendingConfirmationEntry,
  isMcpServerEnabled,
  listWorkspaceSourceFiles,
  resolveAssemblyDecision,
  resolveSourceNameLists,
  scanUserSourceEntries,
  scanWorkspaceSourceEntries,
  type AssemblyDecision,
  type DiscoveredSourceServer,
  type McpSourceScope,
  type PendingConfirmationEntry,
  type SourceDiscoveryAggregate,
  type SourceNameLists,
} from './mcpSourceDiscovery';
