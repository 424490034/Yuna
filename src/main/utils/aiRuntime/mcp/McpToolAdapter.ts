// info MCP 工具适配器
// info 将 MCP 工具注册到 ToolRegistry，注入审批逻辑

import { tool as aiTool, jsonSchema } from 'ai';
import { getToolRegistry } from '../core/tools';
import { McpClientRuntime } from './McpClientRuntime';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { isMcpToolForcePromptBySource } from './mcpSourcePolicy';
import { isCapabilitySourceEnabledNow } from '../ide/ecosystem/capabilitySourcesService';
import { sanitizeMcpToolResult } from './mcpResultSanitizer';
import { createMcpToolName, sortMcpToolsByName } from '../core/tools/mcp/mcpToolsCore';
import type { ToolEntry } from '../core/tools/types';
import type { McpCallToolResponse, McpServerConfig, McpTool } from './types';
import { aiLogger } from '../../logger';

// info 解析工具名，判断是否属于某 server
export function isMcpToolForServer(
  toolName: string,
  serverName: string,
): boolean {
  const safeServerName = serverName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return toolName.startsWith(`mcp__${safeServerName}__`);
}

/** 解析 MCP 服务器所属能力源（内置归 legacy，插件挂载归 plugin，其余归 user） */
function resolveMcpCapabilitySource(
  server: McpServerConfig,
): 'user' | 'workspace' | 'plugin' | 'legacy' {
  if (server.isBuiltin || server.source === 'builtin') {
    return 'legacy';
  }
  if (server.id.startsWith('plugin-mcp:') || server.source === 'market') {
    return 'plugin';
  }
  return 'user';
}

// info 将 MCP 工具调用响应转为模型可读的文本摘要
// info 非文本 content 转为占位符文本而非丢弃
// info 图片/资源等已交付给用户的内容用 [Image: ...] / [Resource: ...] 标注，模型据此理解上下文
// info @param result MCP 工具调用完整响应
// info @returns 模型可读的文本摘要（多 part 用换行连接）
// info B-P1-4: 摘要最大长度上限 — 超大结果（大文件内容/长日志）截断，避免撑爆模型上下文
const MAX_TOOL_RESULT_SUMMARY_LENGTH = 32 * 1024;

function mcpResultToTextSummary(result: McpCallToolResponse): string {
  // info 响应异常时退化为 JSON 字符串，避免模型看到空内容
  if (!result || !result.content || !Array.isArray(result.content)) {
    return JSON.stringify(result).slice(0, MAX_TOOL_RESULT_SUMMARY_LENGTH);
  }

  const parts: string[] = [];
  for (const item of result.content) {
    switch (item.type) {
      case 'text':
        parts.push(item.text || '');
        break;
      case 'image':
        parts.push(
          `[Image: ${item.mimeType || 'image/png'}, delivered to user]`,
        );
        break;
      case 'resource':
        // info blob 资源（二进制）标注为已交付，text 资源直接取文本
        if (item.resource?.blob) {
          parts.push(
            `[Resource: ${item.resource.mimeType || 'application/octet-stream'}, uri=${item.resource.uri || 'unknown'}, delivered to user]`,
          );
        } else {
          parts.push(item.resource?.text || JSON.stringify(item));
        }
        break;
      default:
        // info 未知类型（如 audio）退化为 JSON 字符串，避免信息丢失
        parts.push(JSON.stringify(item));
        break;
    }
  }
  const summary = parts.join('\n');
  // info B-P1-4: 超出上限时截断并标注，保留模型决策所需的前缀信息
  if (summary.length > MAX_TOOL_RESULT_SUMMARY_LENGTH) {
    return `${summary.slice(0, MAX_TOOL_RESULT_SUMMARY_LENGTH)}\n...[MCP 工具结果过长已截断，原始长度 ${summary.length} 字符]`;
  }
  return summary;
}

// info 构建单个 MCP 工具的 ToolEntry
// info registerMcpTools 与 syncMcpToolsToRegistry 共用，避免重复构造逻辑
// info @param server MCP server 配置（提供 name / id / autoApproveTools）
// info @param mcpTool MCP 工具描述
// info @returns 可注册到 ToolRegistry 的工具条目
function buildMcpToolEntry(
  server: McpServerConfig,
  mcpTool: McpTool,
): ToolEntry {
  const toolName = createMcpToolName(server.name, mcpTool.name);
  const isAutoApprove = (server.autoApproveTools || []).includes(mcpTool.name);
  // info 源级强制审批：disabledAutoApproveTools 精确匹配的工具即使列在 autoApproveTools 也必须审批
  const isForcePrompt = isMcpToolForcePromptBySource(server, mcpTool);

  return {
    name: toolName,
    namespace: `mcp:${server.name}`,
    description: mcpTool.description || mcpTool.name,
    defer: isAutoApprove ? 'auto' : 'never',
    // info 支持按 enabledToolIds 过滤，空集时所有 MCP 工具可见
    applies: (scope) => {
      if (!scope.enabledToolIds || scope.enabledToolIds.size === 0) return true;
      return scope.enabledToolIds.has(toolName);
    },
    // info D3: 显式声明 INPUT=unknown / OUTPUT=McpCallToolResponse
    // info 让 toModelOutput 的 output 参数自动推断为 McpCallToolResponse，消除 as 断言
    tool: aiTool<unknown, McpCallToolResponse>({
      description: mcpTool.description || mcpTool.name,
      // info D2: 用 jsonSchema() 显式包装 MCP inputSchema 为 AI SDK Schema
      // info 在源头包装，避免依赖 schemaResolver 的兜底逻辑
      // info jsonSchema() 返回带 schemaSymbol 的包装对象，AI SDK 内部 asSchema() 可直接识别
      inputSchema: jsonSchema(mcpTool.inputSchema),
      execute: async (
        input,
        // 会话中止时联动 abortTool，中止后 MCP 调用不再跑到超时
        options?: { abortSignal?: AbortSignal; toolCallId?: string },
      ) => {
        const callId = `mcp-adapter-${options?.toolCallId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`;
        if (options?.abortSignal) {
          const onAbort = (): void => {
            void McpClientRuntime.abortTool(callId);
          };
          if (options.abortSignal.aborted) {
            onAbort();
          } else {
            options.abortSignal.addEventListener('abort', onAbort, { once: true });
          }
        }
        // info 延迟连接语义:缓存水合的工具可能属于尚未连接的 server
        // info 调用前等待就绪(冷启动时按需连接),避免"工具可见但调用立即失败"
        try {
          await McpClientRuntime.waitForReady(server.id);
        } catch (error) {
          aiLogger.warn(
            `[McpToolAdapter] 工具 "${mcpTool.name}" 等待 server 就绪失败: ${error instanceof Error ? error.message : String(error)}`,
          );
          throw error;
        }
        const result = await McpClientRuntime.callTool(
          server.id,
          mcpTool.name,
          input,
          callId,
        );
        // info P0: MCP 工具返回 isError 时显式抛出错误
        // info 避免错误被静默吞掉导致模型反复调用失败工具或返回空内容
        if (result.isError) {
          // info 提取错误文本（复用现有 content 提取逻辑）
          const errorTexts = result.content
            .filter((c) => c.type === 'text')
            .map((c) => (c as { text: string }).text);
          const errMsg =
            errorTexts.length > 0
              ? errorTexts.join('\n')
              : `MCP 工具 "${mcpTool.name}" 调用失败`;
          aiLogger.warn(
            `[McpToolAdapter] 工具 "${mcpTool.name}" 返回错误: ${errMsg}`,
          );
          throw new Error(errMsg);
        }
        // info D3: 返回完整 McpCallToolResponse，由 toModelOutput 转为模型可读文本摘要
        // info 保留非文本 content（图片/资源等），避免信息丢失
        // info 原实现只 filter text parts 并 join，图片/音频/blob 被静默丢弃
        return result;
      },
      // info D3: toModelOutput 把 execute 返回的 McpCallToolResponse 转为模型可读文本
      // info 非文本 content 用占位符标注（[Image: ...] / [Resource: ...]），模型据此理解上下文
      // info 不提供此钩子时 AI SDK 会把对象 JSON 序列化发给模型，可读性差且浪费 token
      // info 消毒收口：malformed 结果（undefined/空内容/超长）统一规整，防污染对话历史
      toModelOutput: ({ output }) => ({
        type: 'text' as const,
        value: sanitizeMcpToolResult(() => mcpResultToTextSummary(output)),
      }),
      // info 审批门控：非 autoApprove 或源级强制审批的 MCP 工具触发审批弹窗
      // info 恢复完整审批后,敏感 MCP 工具（读写文件/执行命令等）需用户确认后才执行
      needsApproval:
        isForcePrompt || !isAutoApprove ? async () => true : undefined,
    }),
  };
}

// info 注册 MCP 工具到 ToolRegistry
export async function registerMcpTools(serverId: string): Promise<string[]> {
  const tools = McpClientRuntime.getTools(serverId);
  // info 配置解析:IDE 临时 server 优先(内存),其余回落 SQLite store
  const config = McpClientRuntime.getEphemeralConfig(serverId) ?? (await McpServerStore.getById(serverId));
  if (!config) return [];
  // info 整源启停：所属来源被禁用时不再注册该 server 的工具
  if (!isCapabilitySourceEnabledNow(resolveMcpCapabilitySource(config))) {
    return [];
  }

  const registry = getToolRegistry();
  const registeredNames: string[] = [];

  // info 工具级管理：跳过被禁用的工具；稳定排序（注册顺序确定性，防 prompt cache 漂移）
  const disabledSet = new Set(config.disabledTools || []);
  const activeTools = sortMcpToolsByName(tools.filter((t) => !disabledSet.has(t.name)));

  for (const mcpTool of activeTools) {
    const entry = buildMcpToolEntry(config, mcpTool);
    // info 碰撞检测：同名注册属跨 server 消毒碰撞（如 a.b 与 a_b 消毒后同名），
    // 按名字典序确定性保留（origin key 而非插入序），被顶替者留痕可诊断
    const existing = registry.getByName(entry.name);
    if (existing && existing.namespace !== entry.namespace) {
      const keepCurrent = entry.name.localeCompare(existing.name) >= 0;
      aiLogger.warn(
        `[McpToolAdapter] MCP 工具名跨 server 碰撞: ${entry.name}（${entry.namespace} vs ${existing.namespace}），保留 ${keepCurrent ? '新' : '旧'}注册`,
      );
      if (!keepCurrent) {
        continue;
      }
    }
    try {
      registry.register(entry);
      registeredNames.push(entry.name);
    } catch (err) {
      aiLogger.error(
        `[McpToolAdapter] 注册工具失败 ${entry.name}: ${String(err)}`,
      );
    }
  }

  aiLogger.info(
    `[McpToolAdapter] 已注册 ${registeredNames.length} 个工具来自 ${config.name}`,
  );
  return registeredNames;
}

// info 注销 MCP 工具
export async function unregisterMcpTools(serverId: string): Promise<void> {
  // info 配置解析:IDE 临时 server 优先(内存),其余回落 SQLite store
  const config = McpClientRuntime.getEphemeralConfig(serverId) ?? (await McpServerStore.getById(serverId));
  if (!config) return;

  const tools = McpClientRuntime.getTools(serverId);
  const registry = getToolRegistry();

  for (const mcpTool of tools) {
    const toolName = createMcpToolName(config.name, mcpTool.name);
    try {
      registry.deregister(toolName);
    } catch {
      // info 忽略已注销的工具
    }
  }
}

// info 按 selectedToolIds 缩范围：只保留拥有被选 tool id 的 server
// info 复用 isMcpToolForServer 判断 tool id 是否属于某 server（基于 mcp__<serverName>__ 前缀）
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
  // info 缩范围：只对拥有被选 tool id 的 server 读 tools
  // info 淘汰逻辑仍全局执行（覆盖 server uninstall 场景）
  // info 省略时执行全量 reconcile（启动 / 管理后台）
  readonly selectedToolIds?: ReadonlySet<string>;
}

// info pull-based reconcile：拉取活跃 server 列表 → 逐 server register → 淘汰失效工具
// info 1. 不订阅事件，每次请求前 reconcile
// info 2. refreshedNamespaces 防 transient 失败：只有 runtime 状态为 connected 的 namespace 才进 refreshedNamespaces
// info    若某 server 因网络抖动断连，它的旧工具不被淘汰
// info 3. selectedToolIds 缩范围：只对拥有被选 tool id 的 server 读 tools
// info 4. serverDeactivated 无条件淘汰：isActive=false 或已删除的 server 无论是否 refresh 成功都淘汰
// info @param opts 可选参数，selectedToolIds 用于缩小 reconcile 范围
export async function syncMcpToolsToRegistry(
  opts: SyncMcpToolsToRegistryOptions = {},
): Promise<void> {
  const registry = getToolRegistry();

  // info 1. 拉取所有活跃 server 配置（isActive=true）
  const allServers = await McpServerStore.getAll();
  // info 整源启停：来源被禁用的 server 视为不活跃，工具不进入注册表
  const activeServers = allServers.filter(
    (server) =>
      server.isActive &&
      isCapabilitySourceEnabledNow(resolveMcpCapabilitySource(server)),
  );
  const activeNamespaces = new Set(activeServers.map((s) => `mcp:${s.name}`));

  // info 2. 可选按 selectedToolIds 缩范围（淘汰逻辑仍全局执行）
  const targetServers =
    opts.selectedToolIds && opts.selectedToolIds.size > 0
      ? filterServersByToolIds(activeServers, opts.selectedToolIds)
      : activeServers;
  const targetNamespaces = new Set(targetServers.map((s) => `mcp:${s.name}`));

  // info 3. 逐 server 读 tools 并 register（同名覆盖，支持 schema 变更热替换）
  // info targetServers 先按 name 排序：跨 server 碰撞时注册顺序确定性（字典序大者最终胜出，
  // 与 registerMcpTools 的保留规则一致），不随 store 返回顺序漂移
  const freshNames = new Set<string>();
  // info 只有 runtime 状态为 connected 的 namespace 才进 refreshedNamespaces
  // info 防 transient 失败：网络抖动导致断连时旧工具不被误删
  const refreshedNamespaces = new Set<string>();

  const orderedServers = [...targetServers].sort((a, b) => a.name.localeCompare(b.name));
  for (const server of orderedServers) {
    // info 检查 runtime 状态：只有 connected 才视为 listTools 成功
    const runtimeInfo = McpClientRuntime.getRuntimeInfo(server.id);
    if (runtimeInfo.status !== 'connected') {
      aiLogger.warn(
        `[McpToolAdapter] server "${server.name}" runtime 状态为 ${runtimeInfo.status}，跳过 reconcile 保留旧工具`,
      );
      continue;
    }

    const tools = McpClientRuntime.getTools(server.id);
    // info 稳定排序：注册顺序确定性（防 prompt cache 漂移）
    for (const mcpTool of sortMcpToolsByName(tools)) {
      const entry = buildMcpToolEntry(server, mcpTool);
      try {
        registry.register(entry);
        freshNames.add(entry.name);
      } catch (err) {
        aiLogger.error(
          `[McpToolAdapter] reconcile 注册工具失败 ${entry.name}: ${String(err)}`,
        );
      }
    }
    refreshedNamespaces.add(`mcp:${server.name}`);
  }

  // info 4. 淘汰失效工具
  for (const entry of registry.getAll()) {
    if (!entry.namespace.startsWith('mcp:')) continue;
    // info serverDeactivated：server 已停用或被删除，无条件淘汰
    const serverDeactivated = !activeNamespaces.has(entry.namespace);
    // info 淘汰门控：只有 target 命中且 refresh 成功的 namespace 才检查 missing
    // info 未 refresh 成功的 namespace（transient 失败）保留旧工具
    const inSyncScope =
      targetNamespaces.has(entry.namespace) &&
      refreshedNamespaces.has(entry.namespace);
    const missing = !freshNames.has(entry.name);
    if (serverDeactivated || (inSyncScope && missing)) {
      registry.deregister(entry.name);
    }
  }

  aiLogger.info(
    `[McpToolAdapter] reconcile 完成：活跃 ${activeServers.length} 个 server，目标 ${targetServers.length} 个 server，新鲜 ${freshNames.size} 个工具`,
  );
}
