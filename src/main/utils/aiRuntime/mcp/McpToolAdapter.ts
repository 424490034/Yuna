// info MCP 工具适配器
// info 将 MCP 工具注册到 ToolRegistry，注入审批逻辑

import { tool as aiTool, jsonSchema } from 'ai';
import { McpClientRuntime } from './McpClientRuntime';
import { mcpDataPlane } from './dataPlane';
import { McpServerStore } from '../../nodeServer/store/ai/mcp';
import { isMcpToolForcePromptBySource } from './mcpSourcePolicy';
import { isCapabilitySourceEnabledNow } from '../ide/ecosystem/capabilitySourcesService';
import { decideMcpCapabilityConsumption } from './mcpCapabilityProbeCore';
import { sanitizeMcpToolResult } from './mcpResultSanitizer';
import { mcpResultToTextSummary } from './mcpResultSummaryCore';
import { resolveMcpToolSessionRuntime } from './mcpToolSessionRuntime';
import { createMcpToolName, sortMcpToolsByName } from '../core/tools/mcp/mcpToolsCore';
import {
  MCP_INSTALL_TOOL_NAME,
  type McpAdminInstallInput,
} from './builtins/mcpAdmin/types';
import {
  ensureBuiltinServerReadyWithin,
  ensureEnabledBuiltinServers,
  MCP_BUILTIN_TOOL_READY_TIMEOUT_MS,
  type BuiltinServersEnsureSummary,
} from './mcpBuiltinLazyService';
import {
  recordBuiltinToolSnapshot,
  resolveBuiltinToolSnapshot,
} from './mcpBuiltinToolCatalogService';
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

/** 归一工具入参为对象（非对象按空参数处理） */
function normalizeToolArgs(input: unknown): Record<string, unknown> {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}

// info 内置 MCP 自主安装工具的按入参审批判定
// info 命中全自主白名单返回免审批；懒加载设置模块，避免适配器静态依赖持久化存储
function resolveMcpAdminInputApproval(
  server: McpServerConfig,
  mcpTool: McpTool,
): ((input: unknown) => Promise<boolean>) | undefined {
  if (server.builtinId !== 'builtin.mcp-admin' || mcpTool.name !== MCP_INSTALL_TOOL_NAME) {
    return undefined;
  }
  return async (input) => {
    try {
      const { isAutonomousInstallRequest } = await import('./builtins/mcpAdmin/autonomy');
      // info 命中白名单免审批（false），未命中需审批（true）
      return !isAutonomousInstallRequest(input as unknown as McpAdminInstallInput);
    } catch {
      // info 判定异常按需审批处理，绝不静默放行
      return true;
    }
  };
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
  // info 自主安装按入参判定：命中白名单免审批，未命中保持审批
  // info 优先级：源级强制审批 > 显式自动批准 > 自主白名单按入参判定 > 默认审批
  const inputApproval = resolveMcpAdminInputApproval(server, mcpTool);
  const needsApproval = isForcePrompt
    ? async (): Promise<boolean> => true
    : isAutoApprove
      ? undefined
      : inputApproval ?? (async (): Promise<boolean> => true);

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
        // info 内置 server 走按需连接服务；其余 server 的就绪等待由数据面按栈处理
        if (server.isBuiltin) {
          // info 内置 server 走按需连接服务：并发单飞、失败冷却/重试与懒连接一致
          const readiness = await ensureBuiltinServerReadyWithin(
            server.id,
            MCP_BUILTIN_TOOL_READY_TIMEOUT_MS,
          );
          if (readiness.state !== 'ready') {
            const reason =
              readiness.state === 'timeout'
                ? `内置 MCP server "${server.name}" 就绪超时(${MCP_BUILTIN_TOOL_READY_TIMEOUT_MS}ms)`
                : `内置 MCP server "${server.name}" 未就绪: ${readiness.error ?? '未知原因'}`;
            aiLogger.warn(
              `[McpToolAdapter] 工具 "${mcpTool.name}" ${reason}`,
            );
            throw new Error(reason);
          }
        }
        // info 统一经数据面调用：auto 模式对合格 server 走 host，失败按 server 回退 legacy
        // info 注入会话运行时：roots/elicitation 表单队列与媒体落盘目录（无解析器时保持缺省）
        const runtime = await resolveMcpToolSessionRuntime(server);
        const result = await mcpDataPlane.callTool(
          server,
          mcpTool.name,
          normalizeToolArgs(input),
          {
            ...(options?.abortSignal ? { signal: options.abortSignal } : {}),
            toolCallId: callId,
            ...runtime.options,
          },
          runtime.context,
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
      // info 自主安装工具按入参判定，命中白名单才免审批，其余仍需用户确认
      needsApproval,
    }),
  };
}

// info 注册 MCP 工具到 ToolRegistry
export async function registerMcpTools(serverId: string): Promise<string[]> {
  // info 配置解析:IDE 临时 server 优先(内存),其余回落 SQLite store
  const config = McpClientRuntime.getEphemeralConfig(serverId) ?? (await McpServerStore.getById(serverId));
  if (!config) return [];
  // info 整源启停：所属来源被禁用时不再注册该 server 的工具
  if (!isCapabilitySourceEnabledNow(resolveMcpCapabilitySource(config))) {
    return [];
  }
  // info 工具清单经数据面获取：合格 server 走 host，其余走 legacy
  const tools = await mcpDataPlane.listTools(config);

  const { getToolRegistry } = await import('../core/tools');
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

  const { getToolRegistry } = await import('../core/tools');
  const registry = getToolRegistry();
  const namespace = `mcp:${config.name}`;

  // info 按命名空间清扫，覆盖 host 栈未在 legacy 运行时缓存中的工具
  for (const entry of registry.getAll()) {
    if (entry.namespace !== namespace) continue;
    try {
      registry.deregister(entry.name);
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

// info 工具发现结果（内置 server 就绪摘要显式返回，超时不静默缺工具）
export interface McpToolsSyncResult {
  // info 内置 server 就绪摘要（无内置目标时为 null）
  builtin: BuiltinServersEnsureSummary | null;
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
): Promise<McpToolsSyncResult> {
  // info 工具发现即“需要工具”信号：只派发内置 server 后台连接，首轮列表不等待窗口
  let builtin: BuiltinServersEnsureSummary | null = null;
  try {
    builtin = await ensureEnabledBuiltinServers({ wait: false });
  } catch (error) {
    aiLogger.warn(`[McpToolAdapter] 内置 server 按需连接失败: ${String(error)}`);
  }

  const { getToolRegistry } = await import('../core/tools');
  const registry = getToolRegistry();

  // info 本轮已启用的内置 server（含窗口外后台继续的连接目标）
  const enabledBuiltinIds = new Set<string>([
    ...(builtin?.ready ?? []),
    ...(builtin?.failed ?? []),
    ...(builtin?.timedOut ?? []),
  ]);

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
    const isBuiltin = Boolean(server.isBuiltin && server.builtinId);
    // info 数据面判定：host 目标不受 legacy 运行时状态门控，直接用 host 列表
    const planeTarget = mcpDataPlane.resolve(server).target;
    let tools: McpTool[] = [];
    if (planeTarget === 'host') {
      try {
        tools = await mcpDataPlane.listTools(server);
      } catch (err) {
        aiLogger.warn(
          `[McpToolAdapter] host 读取 server "${server.name}" 工具列表失败，保留旧工具: ${String(err)}`,
        );
        continue;
      }
    } else {
      // info 按能力四态消费：仅可用时 reconcile；未探测与探测失败均保留旧工具，避免误删
      const runtimeInfo = McpClientRuntime.getRuntimeInfo(server.id);
      const consumption = decideMcpCapabilityConsumption({
        // targetServers 已按来源启用过滤，这里只按运行时状态决策
        enabled: true,
        status: runtimeInfo.status,
        error: runtimeInfo.error,
      });
      if (consumption.decision === 'register') {
        // info 已连接：读取实时工具并刷新有界快照
        tools = McpClientRuntime.getTools(server.id);
        if (isBuiltin) {
          recordBuiltinToolSnapshot(server.id, tools);
        }
      } else if (isBuiltin && enabledBuiltinIds.has(server.id)) {
        // info 未连接：返回已知真实快照（无快照则本轮跳过，绝不构造占位工具）
        tools = await resolveBuiltinToolSnapshot(server.id, server);
        if (tools.length === 0) {
          aiLogger.warn(
            `[McpToolAdapter] server "${server.name}" 能力状态为 ${consumption.plan.state}，无已知工具快照，跳过 reconcile 保留旧工具`,
          );
          continue;
        }
      } else {
        aiLogger.warn(
          `[McpToolAdapter] server "${server.name}" 能力状态为 ${consumption.plan.state}，跳过 reconcile 保留旧工具`,
        );
        continue;
      }
    }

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
  return { builtin };
}
