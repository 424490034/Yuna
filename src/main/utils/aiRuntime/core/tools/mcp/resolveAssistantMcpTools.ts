// info 从 Agent 配置解析可用的 MCP 工具集
// info 用于请求未显式携带 mcpToolIds 时,从 agent 配置推断默认 MCP 工具列表
// info 使非 ClaudeCode agent 也能调用 MCP 工具

import { McpClientRuntime } from '../../../mcp/McpClientRuntime';
import { mcpDataPlane } from '../../../mcp/dataPlane';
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
  // info 调用方工作区根：按根补充工作区直连发现与项目插件贡献的 server
  readonly workspaceRoot?: string | null;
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

// info server 工具缺口分级:决定日志档位与是否触发按需连接
// info connected-empty=已连接但零工具(真异常,唯一保留 warn 的档)
// info policy-disabled=工具全被源级策略禁用(用户显式选择,静默)
// info connecting=连接进行中(等下一轮,静默)
// info dormant-builtin=内置休眠(autoStart=false,需先完成内置配置,info)
// info builtin-not-ready=内置启动期未就绪(仅信息留痕)
// info untrusted=stdio 未信任(等用户确认,info)
// info cold-connect=启用但未连接:触发按需连接(info)
type McpToolGapKind =
  | 'connected-empty'
  | 'policy-disabled'
  | 'connecting'
  | 'dormant-builtin'
  | 'builtin-not-ready'
  | 'untrusted'
  | 'cold-connect';

// info 缺口日志转换去重:同一 server 同一档位只报一次,档位变化(如休眠→连接中→空工具)才再报
// info 与连接状态事件同语义——告警跟随状态迁移,不随对话轮次重复刷屏
const reportedToolGaps = new Map<string, McpToolGapKind>();

/**
 * 分级判定 server 的工具缺口并输出对应档位日志
 *
 * @param server server 配置
 * @param rawCount 运行时原始工具数(源级策略过滤前;进入本判定时过滤后必为 0)
 */
function reportToolGap(
  server: McpServerConfig,
  rawCount: number,
): void {
  const runtime = McpClientRuntime.getRuntimeInfo(server.id);
  const kind: McpToolGapKind = ((): McpToolGapKind => {
    if (runtime.status === 'connected') {
      // info 已连接但连原始工具都没有 = tools/list 空或失败,真异常;
      // info 有原始工具却全被过滤 = 源级策略全禁用(用户显式选择,静默)
      return rawCount === 0 ? 'connected-empty' : 'policy-disabled';
    }
    if (runtime.status === 'connecting') {
      return 'connecting';
    }
    if (server.isBuiltin) {
      // info 内置休眠(autoStart=false,seed 明示「需配置密钥默认不注册」):不发起注定失败的连接
      return server.autoStart ? 'builtin-not-ready' : 'dormant-builtin';
    }
    if (server.transport === 'stdio' && !server.isTrusted) {
      return 'untrusted';
    }
    return 'cold-connect';
  })();

  // info 按需连接(冷的非内置启用 server):连接去重与失败退避由运行时 warmToolsCache 负责
  if (kind === 'cold-connect') {
    void McpClientRuntime.warmToolsCache(server.id).catch(() => {
      // info 失败已由运行时打点,此处静默
    });
  }

  // info 转换去重:同档位静默(首轮报一次,状态迁移才再报)
  if (reportedToolGaps.get(server.id) === kind) {
    return;
  }
  reportedToolGaps.set(server.id, kind);

  const reasonText: Record<McpToolGapKind, string> = {
    'connected-empty': '已连接但工具列表为空(tools/list 无结果),其工具对 Agent 不可见',
    'policy-disabled': '工具已被源级策略全部禁用,按用户配置不对 Agent 暴露',
    connecting: '连接进行中,工具将在就绪后对 Agent 可见',
    'dormant-builtin': '内置休眠(autoStart=false,需先完成内置配置后重连),其工具本轮不可用',
    'builtin-not-ready': '内置 server 启动期未就绪,其工具本轮不可用',
    untrusted: 'stdio server 未信任,等待用户在 MCP 管理页确认后才可连接',
    'cold-connect': '已启用但未连接,已触发按需连接(就绪后下一轮生效)',
  };
  if (kind === 'connected-empty') {
    aiLogger.warn(`[ide-agent] MCP server "${server.name}" ${reasonText[kind]}`);
    return;
  }
  aiLogger.info(`[ide-agent] MCP server "${server.name}" ${reasonText[kind]}`);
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

  // info 拉取所有活跃 server（带工作区根时含该工作区直连发现与项目插件贡献）
  const allServers = await McpServerStore.getAll(options?.workspaceRoot);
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

  // info 并发读取各 server 的工具列表（经统一数据面：合格 server 走 host）
  const perServerResults = await Promise.allSettled(
    servers.map(async (server) => {
      const raw = await mcpDataPlane.listTools(server);
      // info 源级策略过滤: 移除被禁用的工具
      const tools = raw.filter((tool) => !isToolDisabled(server, tool));
      // info host 栈已尝试读取；零工具只对 legacy 栈做缺口分级（避免 legacy 运行时误判）
      if (tools.length === 0 && mcpDataPlane.resolve(server).target === 'legacy') {
        reportToolGap(server, raw.length);
      }
      return tools;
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
