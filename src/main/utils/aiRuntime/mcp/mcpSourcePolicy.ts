// info MCP 源级工具策略
// info 源级控制工具可见性:disabledTools/disabledAutoApproveTools 支持 4 种匹配规则
// info 1. 裸工具名: toolName
// info 2. 工具 ID: toolId
// info 3. 完整限定名: mcp__{serverName}__{toolName}
// info 4. 通配符: mcp__{camelServerName}__*

import type { McpServerConfig } from './types';

// info 策略判定输入的工具描述
export interface McpPolicyTool {
  // info 工具 ID(可选,等同裸工具名)
  id?: string;
  // info 工具名(必填)
  name: string;
}

// info 源级工具访问结果
export interface McpSourceToolAccess {
  // info 是否启用
  enabled: boolean;
  // info 审批模式:auto=自动批准,prompt=需人工确认
  approval: 'auto' | 'prompt';
}

// info 将下划线/连字符分隔的标识符转换为 camelCase
// info 例如 'my_tool' / 'my-tool' -> 'myTool',用于生成 MCP 工具名别名
function toCamelCase(input: string): string {
  if (!input) return '';
  // info 拆分下划线、连字符、空格、点等常见分隔符
  const parts = input.split(/[_\-\s.]+/);
  if (parts.length === 0) return '';
  // info 首段保持原样(首字母不大写),后续段首字母大写
  const head = parts[0].replace(/[^a-zA-Z0-9]/g, '');
  const tail = parts.slice(1).map((p) => {
    const cleaned = p.replace(/[^a-zA-Z0-9]/g, '');
    if (cleaned.length === 0) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  });
  return head + tail.join('');
}

// info 构建完整限定名:mcp__{serverName}__{toolName}
export function buildMcpWireToolId(serverName: string, toolName: string): string {
  return `mcp__${toCamelCase(serverName)}__${toolName}`;
}

// info 构建通配符前缀:mcp__{camelServerName}__*
export function buildMcpWireWildcard(serverName: string): string {
  return `mcp__${toCamelCase(serverName)}__*`;
}

// info 判断单条规则是否匹配指定工具
// info 支持裸名/ID/完整限定名/通配符四种形式
export function matchesMcpSourceToolRule(
  value: string,
  server: Pick<McpServerConfig, 'name'>,
  tool: McpPolicyTool,
): boolean {
  // info 裸工具名匹配
  if (value === tool.name) return true;
  // info 工具 ID 匹配
  if (tool.id && value === tool.id) return true;
  // info 完整限定名匹配
  if (value === buildMcpWireToolId(server.name, tool.name)) return true;
  // info 通配符匹配:mcp__{camelServerName}__*
  if (value === buildMcpWireWildcard(server.name)) return true;
  return false;
}

// info 判断工具是否被源级禁用
// info 检查 server.disabledTools 列表是否包含匹配规则
export function isMcpToolDisabledBySource(
  server: Pick<McpServerConfig, 'name' | 'disabledTools'>,
  tool: McpPolicyTool,
): boolean {
  return (
    server.disabledTools?.some((value) =>
      matchesMcpSourceToolRule(value, server, tool),
    ) ?? false
  );
}

// info 判断工具是否被源级强制需人工确认
// info 检查 server.disabledAutoApproveTools 列表是否包含匹配规则
export function isMcpToolForcePromptBySource(
  server: Pick<McpServerConfig, 'name' | 'disabledAutoApproveTools'>,
  tool: McpPolicyTool,
): boolean {
  return (
    server.disabledAutoApproveTools?.some((value) =>
      matchesMcpSourceToolRule(value, server, tool),
    ) ?? false
  );
}

// info 综合解析工具的源级访问策略
// info 优先级:禁用 > 强制 prompt > 默认 auto
export function resolveMcpSourceToolAccess(
  server: Pick<McpServerConfig, 'name' | 'disabledTools' | 'disabledAutoApproveTools'>,
  tool: McpPolicyTool,
): McpSourceToolAccess {
  // info 被禁用时返回不可见
  if (isMcpToolDisabledBySource(server, tool)) {
    return { enabled: false, approval: 'prompt' };
  }
  // info 被强制 prompt 时返回可见但需确认
  if (isMcpToolForcePromptBySource(server, tool)) {
    return { enabled: true, approval: 'prompt' };
  }
  // info 默认自动批准
  return { enabled: true, approval: 'auto' };
}

// info 过滤被源级禁用的工具列表
// info 用于 listTools 返回时移除不可见工具
export function filterEnabledTools<T extends McpPolicyTool>(
  server: Pick<McpServerConfig, 'name' | 'disabledTools' | 'disabledAutoApproveTools'>,
  tools: T[],
): T[] {
  return tools.filter((tool) => !isMcpToolDisabledBySource(server, tool));
}
