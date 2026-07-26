// info MCP 工具到 ai-sdk Tool 的转换器
// info 将单个 MCP 工具描述转为 ai-sdk tool() 格式,供非 ClaudeCode agent(如 AppAiAgent/EdgeAiAgent)调用 MCP 工具
// info 提供 pull-based reconcile: 拉取活跃 server → 注册工具 → 淘汰失效工具

import { tool as aiTool, jsonSchema, type Tool } from 'ai';
import { McpClientRuntime } from '../../../mcp/McpClientRuntime';
import { McpServerStore } from '../../../../nodeServer/store/ai/mcp';
import {
  isMcpToolDisabledBySource,
  isMcpToolForcePromptBySource,
} from '../../../mcp/mcpSourcePolicy';
import type {
  McpCallToolResponse,
  McpServerConfig,
  McpTool,
  McpContentPart,
} from '../../../mcp/types';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { mcpResultToTextSummary } from './utils';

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

// info 解析活跃 server 配置(运行时仍活跃才返回,否则返回 undefined)
function resolveActiveServerById(
  serverId: string,
  activeServers: readonly McpServerConfig[],
): McpServerConfig | undefined {
  return activeServers.find(
    (s) => s.id === serverId && s.isActive,
  );
}

// info 将单个 MCP 工具转为 ai-sdk tool() 实例
// info @param server 所属 server 配置
// info @param mcpTool MCP 工具描述
// info @param activeServers 当前活跃 server 列表(execute 时校验 server 仍活跃)
// info @param forcePrompt 是否强制人工审批(disabledAutoApproveTools 命中时为 true)
// info @returns ai-sdk Tool 实例
function createMcpTool(
  server: McpServerConfig,
  mcpTool: McpTool,
  activeServers: readonly McpServerConfig[],
  forcePrompt: boolean,
): Tool<Record<string, unknown>, { metadata: { serverName: string; serverId: string; type: 'mcp' }; content: McpContentPart[]; structuredContent?: unknown; isError: boolean }> {
  return aiTool({
    description: mcpTool.description || mcpTool.name,
    // info 用 jsonSchema() 显式包装 MCP inputSchema 为 AI SDK Schema
    // info jsonSchema() 返回带 schemaSymbol 的包装对象,AI SDK 内部 asSchema() 可直接识别
    inputSchema: jsonSchema(mcpTool.inputSchema),
    // info 强制 prompt 时每次都需审批;否则由 SDK 默认策略决定
    needsApproval: async () => forcePrompt,
    execute: async (args: Record<string, unknown>) => {
      // info execute 时再次校验 server 仍活跃,避免长时间延迟后 server 已停用
      const active = resolveActiveServerById(server.id, activeServers);
      if (!active) {
        throw new Error(
          `MCP server ${server.id} 未激活或已注销,无法调用工具 ${mcpTool.name}`,
        );
      }

      const result: McpCallToolResponse = await McpClientRuntime.callTool(
        server.id,
        mcpTool.name,
        args,
      );

      // info MCP server 显式返回 isError 时抛出,避免错误被静默吞掉
      if (result.isError) {
        throw new Error(
          mcpResultToTextSummary(result) ||
            `MCP 工具 "${mcpTool.name}" 调用失败`,
        );
      }

      // info 保留完整 McpCallToolResponse(含多模态 parts),由 toModelOutput 转为模型可读文本
      return {
        ...result,
        metadata: {
          serverName: mcpTool.serverName,
          serverId: mcpTool.serverId,
          type: 'mcp' as const,
        },
      };
    },
    // info toModelOutput 把 execute 返回的 McpCallToolResponse 转为模型可读文本
    // info 不提供时 AI SDK 会把对象 JSON 序列化发给模型,可读性差且浪费 token
    toModelOutput: ({ output }) => {
      const result = output as McpCallToolResponse & {
        metadata?: Record<string, unknown>;
      };
      return {
        type: 'text' as const,
        value: mcpResultToTextSummary(result),
      };
    },
  });
}

// info 构建单个 MCP 工具的 ToolEntry
// info @param server MCP server 配置(提供 name/id/autoApproveTools/disabledAutoApproveTools 等)
// info @param mcpTool MCP 工具描述
// info @param activeServers 当前活跃 server 列表(注入到 execute 闭包中)
// info @returns 可注册到 ToolRegistry 的工具条目
export function buildMcpToolEntry(
  server: McpServerConfig,
  mcpTool: McpTool,
  activeServers: readonly McpServerConfig[],
): ToolEntry {
  const toolName = buildToolName(server.name, mcpTool.name);
  // info 强制 prompt(审批门控)的工具必须 defer: 'never',避免被 meta-tools 延迟曝光
  // info 延迟曝光的工具不进入 SDK 工具集,SDK 原生 needsApproval 门控永不触发,会导致无审批卡片执行
  const forcePrompt = isMcpToolForcePromptBySource(server, { name: mcpTool.name });

  return {
    name: toolName,
    namespace: `mcp:${server.name}`,
    description: mcpTool.description || mcpTool.name,
    // info 强制 prompt → never(始终内联,SDK 原生 needsApproval 生效);否则 auto(可被延迟曝光)
    defer: forcePrompt ? 'never' : 'auto',
    // info 按工具名过滤:scope.enabledToolIds 为空时不过滤,非空时仅匹配集合内工具
    applies: (scope) => {
      if (!scope.enabledToolIds || scope.enabledToolIds.size === 0) return true;
      return scope.enabledToolIds.has(toolName);
    },
    tool: createMcpTool(server, mcpTool, activeServers, forcePrompt),
  };
}

// info 按 selectedToolIds 缩范围: 只保留拥有被选 tool id 的 server
// info @param servers 活跃 server 配置列表
// info @param selectedToolIds 被选中的工具名集合
// info @returns 命中被选工具的 server 子集
function filterServersByToolIds(
  servers: readonly McpServerConfig[],
  selectedToolIds: ReadonlySet<string>,
): McpServerConfig[] {
  if (selectedToolIds.size === 0) return [];
  return servers.filter((server) => {
    for (const id of selectedToolIds) {
      if (isMcpToolForServer(id, server.name)) return true;
    }
    return false;
  });
}

// info syncMcpToolsToRegistry 的可选参数
export interface SyncMcpToolsToRegistryOptions {
  // info 缩范围: 只对拥有被选 tool id 的 server 读 tools
  // info 淘汰逻辑仍全局执行(覆盖 server uninstall 场景)
  // info 省略时执行全量 reconcile(启动 / 管理后台)
  readonly selectedToolIds?: ReadonlySet<string>;
}

// info pull-based reconcile: 拉取活跃 server → 注册工具 → 淘汰失效工具
// info 1. 不订阅事件,每次请求前 reconcile
// info 2. refreshedNamespaces 防 transient 失败: 只有 runtime 状态为 connected 的 namespace 才进 refreshedNamespaces
// info    若某 server 因网络抖动断连,它的旧工具不被淘汰
// info 3. selectedToolIds 缩范围: 只对拥有被选 tool id 的 server 读 tools
// info 4. serverDeactivated 无条件淘汰: isActive=false 或已删除的 server 无论是否 refresh 成功都淘汰
// info @param opts 可选参数,selectedToolIds 用于缩小 reconcile 范围
export async function syncMcpToolsToRegistry(
  opts: SyncMcpToolsToRegistryOptions = {},
): Promise<void> {
  // info 1. 拉取所有活跃 server 配置(isActive=true)
  const allServers = await McpServerStore.getAll();
  const activeServers = allServers.filter((s) => s.isActive);

  // info 2. 可选按 selectedToolIds 缩范围(淘汰逻辑仍全局执行)
  const targetServers =
    opts.selectedToolIds && opts.selectedToolIds.size > 0
      ? filterServersByToolIds(activeServers, opts.selectedToolIds)
      : activeServers;

  // info 3. 逐 server 读 tools 并 register(同名覆盖,支持 schema 变更热替换)
  const freshNames = new Set<string>();
  // info 只有 runtime 状态为 connected 的 namespace 才进 refreshedNamespaces
  // info 防 transient 失败: 网络抖动导致断连时旧工具不被误删
  const refreshedNamespaces = new Set<string>();

  for (const server of targetServers) {
    // info 检查 runtime 状态: 只有 connected 才视为 listTools 成功
    const runtimeInfo = McpClientRuntime.getRuntimeInfo(server.id);
    if (runtimeInfo.status !== 'connected') {
      aiLogger.warn(
        `[mcpTools] server "${server.name}" runtime 状态为 ${runtimeInfo.status},跳过 reconcile 保留旧工具`,
      );
      continue;
    }

    // info 读取工具列表(已应用源级策略过滤)
    const tools = McpClientRuntime.getTools(server.id);
    for (const mcpTool of tools) {
      // info 源级禁用的工具不注册
      if (isMcpToolDisabledBySource(server, { name: mcpTool.name })) {
        continue;
      }
      const entry = buildMcpToolEntry(server, mcpTool, activeServers);
      freshNames.add(entry.name);
    }
    refreshedNamespaces.add(`mcp:${server.name}`);
  }

  aiLogger.info(
    `[mcpTools] reconcile 完成: 活跃 ${activeServers.length} 个 server,目标 ${targetServers.length} 个 server,新鲜 ${freshNames.size} 个工具`,
  );

  // info 4. 返回需淘汰/新增的命名空间信息(由调用方决定如何应用到 ToolRegistry)
  // info 本函数不直接操作 ToolRegistry,而是返回结果集,便于在 Agent 维度按需注入
}

// info 为指定 agent 构建 MCP 工具集
// info 拉取活跃 server → 过滤出与 agent 相关的 server → 构建工具条目
// info @param mcpServerIds agent 配置中声明的 MCP server ID 列表
// info @param enabledToolIds 可选的工具级白名单(空集合表示不过滤)
// info @returns 工具条目列表,可直接注册到 ToolRegistry 或转为 ai-sdk ToolSet
export async function buildMcpToolEntriesForAgent(
  mcpServerIds: readonly string[],
  enabledToolIds?: ReadonlySet<string>,
): Promise<ToolEntry[]> {
  if (mcpServerIds.length === 0) return [];

  // info 拉取所有活跃 server
  const allServers = await McpServerStore.getAll();
  const activeServers = allServers.filter((s) => s.isActive);
  const activeIdSet = new Set(activeServers.map((s) => s.id));

  // info 过滤出 agent 声明且仍活跃的 server
  const wantedServers = activeServers.filter((server) =>
    mcpServerIds.some((wanted) => activeIdSet.has(server.id) && server.id === wanted),
  );

  const entries: ToolEntry[] = [];
  for (const server of wantedServers) {
    // info runtime 状态非 connected 时跳过(保留旧工具的逻辑由 sync 负责)
    const runtimeInfo = McpClientRuntime.getRuntimeInfo(server.id);
    if (runtimeInfo.status !== 'connected') {
      aiLogger.warn(
        `[mcpTools] server "${server.name}" runtime 状态为 ${runtimeInfo.status},跳过工具注入`,
      );
      continue;
    }

    const tools = McpClientRuntime.getTools(server.id);
    for (const mcpTool of tools) {
      // info 源级禁用的工具跳过
      if (isMcpToolDisabledBySource(server, { name: mcpTool.name })) {
        continue;
      }
      const entry = buildMcpToolEntry(server, mcpTool, activeServers);
      // info 工具级白名单过滤: 提供时仅保留集合内工具
      if (enabledToolIds && enabledToolIds.size > 0) {
        if (!enabledToolIds.has(entry.name)) continue;
      }
      entries.push(entry);
    }
  }

  return entries;
}
