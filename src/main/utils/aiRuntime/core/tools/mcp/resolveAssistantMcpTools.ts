// info 从 Agent 配置解析可用的 MCP 工具集
// info 用于请求未显式携带 mcpToolIds 时,从 agent 配置推断默认 MCP 工具列表
// info 使非 ClaudeCode agent(如 AppAiAgent/EdgeAiAgent)也能调用 MCP 工具

import { McpClientRuntime } from '../../../mcp/McpClientRuntime';
import { McpServerStore } from '../../../../nodeServer/store/ai/mcp';
import {
  isMcpToolDisabledBySource,
} from '../../../mcp/mcpSourcePolicy';
import type { McpServerConfig, McpTool } from '../../../mcp/types';
import { createMcpToolName } from './mcpToolsCore';
import { aiLogger } from '../../../../logger';

// info MCP 工具选择模式
// info auto = 自动选择所有活跃 server 的工具
// info manual = 手动选择 agent 配置中声明的 server 的工具
// info disabled = 禁用 MCP 工具
export type McpMode = 'auto' | 'manual' | 'disabled';

// info 解析输入: Agent 配置中与 MCP 相关的字段
// info 适配 yuan-platform 的 AgentConfig.mcps
export interface AgentMcpConfig {
  // info MCP server ID 列表(AgentConfig.mcps 字段)
  readonly mcpServerIds: readonly string[];
  // info MCP 选择模式(未指定时按 mcpServerIds 推断)
  readonly mcpMode?: McpMode;
}

// info 解析可选项:洋葱圈集成的注入与排除入口(向后兼容,全部可选)
export interface ResolveMcpToolsOptions {
  // info 额外注入的 server(如 IDE 专属临时 server),auto/manual 模式均合并
  readonly extraServers?: readonly McpServerConfig[];
  // info 需排除的 server ID(auto 模式下生效,如 IDE 级禁用的继承 server)
  readonly excludedServerIds?: ReadonlySet<string>;
}

// info 推断 agent 的有效 MCP 选择模式
// info 显式设置时优先使用;否则若声明了 server 列表则视为 manual,否则 disabled
// info @param config agent MCP 配置
// info @returns 有效的 MCP 选择模式
export function getEffectiveMcpMode(config: AgentMcpConfig): McpMode {
  if (config.mcpMode) return config.mcpMode;
  return config.mcpServerIds.length > 0 ? 'manual' : 'disabled';
}

// info 按 MCP 模式解析 agent 可见的 server 列表
// info auto 模式返回所有活跃 server;manual 模式仅返回 agent 声明且活跃的 server
// info @param activeServers 当前活跃 server 列表
// info @param config agent MCP 配置
// info @returns 命中模式的 server 子集
function resolveServersForAgent(
  activeServers: readonly McpServerConfig[],
  config: AgentMcpConfig,
): McpServerConfig[] {
  const mode = getEffectiveMcpMode(config);
  if (mode === 'auto') return [...activeServers];
  if (mode === 'disabled') return [];
  // info manual: 仅保留 agent 声明且活跃的 server
  const wantedIds = new Set(config.mcpServerIds);
  return activeServers.filter((server) => wantedIds.has(server.id));
}

// info 判断工具是否被源级策略禁用
function isToolDisabled(
  server: McpServerConfig,
  tool: McpTool,
): boolean {
  return isMcpToolDisabledBySource(server, { name: tool.name });
}

// info 解析结果: 同时返回 server 配置和工具列表,便于调用方进一步构建 ToolSet
export interface ResolvedMcpTools {
  // info 命中的 server 配置列表(供 execute 闭包使用)
  readonly servers: McpServerConfig[];
  // info 所有 server 的工具扁平列表(已应用源级策略过滤)
  readonly tools: McpTool[];
}

// info 从 agent 配置解析可用的 MCP 工具集
// info 当请求未显式携带 mcpToolIds 时,用于推断默认 MCP 工具列表
// info @param config agent MCP 配置
// info @param options 可选项:额外注入 server / 排除 server(洋葱圈集成)
// info @returns 解析结果(包含 server 列表和工具列表);agent 未声明或 MCP 禁用时返回空
export async function resolveAssistantMcpTools(
  config: AgentMcpConfig,
  options?: ResolveMcpToolsOptions,
): Promise<ResolvedMcpTools> {
  const mode = getEffectiveMcpMode(config);
  if (mode === 'disabled') {
    return { servers: [], tools: [] };
  }

  // info 拉取所有活跃 server
  const allServers = await McpServerStore.getAll();
  let activeServers = allServers.filter((s) => s.isActive);

  // info auto 模式应用排除名单(如 IDE 级禁用的继承 server)
  if (mode === 'auto' && options?.excludedServerIds?.size) {
    const excluded = options.excludedServerIds;
    activeServers = activeServers.filter((s) => !excluded.has(s.id));
  }

  // info 按模式过滤出 agent 可见的 server
  let servers = resolveServersForAgent(activeServers, config);

  // info 合并额外注入的 server(去重,以注入配置为准)
  if (options?.extraServers?.length) {
    const known = new Set(servers.map((s) => s.id));
    servers = [...servers, ...options.extraServers.filter((s) => !known.has(s.id))];
  }

  if (servers.length === 0) {
    return { servers: [], tools: [] };
  }

  // info 并发读取各 server 的工具列表
  const perServerResults = await Promise.allSettled(
    servers.map(async (server) => {
      const tools = McpClientRuntime.getTools(server.id);
      // info 源级策略过滤: 移除被禁用的工具
      return tools.filter((tool) => !isToolDisabled(server, tool));
    }),
  );

  // info 聚合成功的 server 工具,失败的 server 记录日志后忽略
  const validServers: McpServerConfig[] = [];
  const allTools: McpTool[] = [];
  servers.forEach((server, index) => {
    const result = perServerResults[index];
    if (result.status === 'fulfilled') {
      validServers.push(server);
      allTools.push(...result.value);
    } else {
      aiLogger.warn(
        `[resolveAssistantMcpTools] 读取 server "${server.name}" 工具列表失败`,
        { serverId: server.id, error: String(result.reason) },
      );
    }
  });

  // info 稳定排序（按限定名）：聚合顺序确定性，防工具清单漂移使 prompt cache 失效
  const sortedTools = [...allTools].sort((a, b) => {
    const aKey = `${a.serverName}:${a.name}`;
    const bKey = `${b.serverName}:${b.name}`;
    return aKey.localeCompare(bKey);
  });
  return { servers: validServers, tools: sortedTools };
}

// info 从 agent 配置解析 MCP 工具名(完整限定名)列表
// info 用于将工具名注入到 ToolApplyScope.enabledToolIds,实现按需曝光
// info @param config agent MCP 配置
// info @returns 工具完整限定名列表(createMcpToolName 格式: mcp__<serverName>_<toolName>)
export async function resolveAssistantMcpToolIds(
  config: AgentMcpConfig,
): Promise<string[]> {
  const { servers, tools } = await resolveAssistantMcpTools(config);
  if (servers.length === 0 || tools.length === 0) return [];

  // info 构建 serverName → server 映射,用于按 tool.serverName 反查
  const serverByName = new Map(servers.map((s) => [s.name, s]));
  const toolIds: string[] = [];
  for (const mcpTool of tools) {
    // info 优先用 tool 自带的 serverName 反查 server 配置,失败则跳过(防不一致数据)
    const server = serverByName.get(mcpTool.serverName);
    if (!server) continue;
    toolIds.push(createMcpToolName(server.name, mcpTool.name));
  }
  return toolIds;
}
