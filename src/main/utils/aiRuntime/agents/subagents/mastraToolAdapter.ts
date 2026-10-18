// info 工具继承适配器 — 主 Agent 工具池（AnyAgentTool[]）→ Mastra tool
// info 子智能体工具运行时继承自调用它的主 Agent 工具池（含 base + 特定 + MCP 适配工具）
// info 支持工具名白名单 + MCP server 白名单 + MCP 模式裁剪

import { createTool } from '@mastra/core/tools';
import type { PublicSchema } from '@mastra/schema-compat/schema';
import { z } from 'zod';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { resolveToolInputSchema } from '../../../ai/tools/_shared/schemaResolver';
import { aiLogger } from '../../../logger';
import type { McpMode } from './types';

// info Mastra tool 类型别名
type MastraTool = ReturnType<typeof createTool>;

// info 从工具名提取 MCP server 标识
// info 兼容两种注册命名：旧双下划线 mcp__{server}__{tool}（claudeCode/DSH 契约）与
// info 新单下划线 mcp__{server}_{tool}（mcpToolsCore mint）；消毒后 server 段不可能含双下划线，
// info 故首个 __ 边界优先匹配单下划线形态（server 段贪婪到最右 __ 也无法区分时回退首边界）
// info serverName 经消毒，可含字母/数字/下划线/连字符；非 MCP 工具返回 null
function extractMcpServerFromToolName(toolName: string): string | null {
  const doubleMatch = toolName.match(/^mcp__([a-zA-Z0-9_-]+)__/);
  if (doubleMatch) return doubleMatch[1];
  const singleMatch = toolName.match(/^mcp__([a-zA-Z0-9_-]+)_[a-zA-Z0-9_]+$/);
  return singleMatch ? singleMatch[1] : null;
}

// info 解析 AnyAgentTool.parameters → Mastra inputSchema
// info 复用共享 schema 解析器，统一处理 Zod/AI SDK Schema 包装/纯 JSON Schema 三种形态
// info Mastra 的 createTool 内部会调用 toStandardSchema(inputSchema) 包裹为 AiSdkSchemaWrapper
// info AiSdkSchemaWrapper 通过 this.#schema.jsonSchema / this.#schema.validate 访问底层 schema
// info 因此 inputSchema 必须是 AI SDK Schema 包装对象（由 asSchema() / jsonSchema() 返回）
// info 直接传 Zod schema 或纯 JSON Schema 会导致 #toJsonSchema 访问 undefined 抛 JSON 解析错误

// info 单个 AnyAgentTool → Mastra tool 转换
// info 复用现有工具的 execute 逻辑（AnyAgentTool.execute 自行解析参数）
// info inputSchema 从 parameters（JSON Schema/TypeBox）转换为 Standard Schema，让模型获取工具参数定义
function toMastraTool(tool: AnyAgentTool): MastraTool {
  return createTool({
    id: tool.name,
    description: tool.description,
    // info 跨包 unique symbol 类型差异：AI SDK Schema 与 Mastra PublicSchema 在 TypeScript 中不兼容
    // info 运行时通过 ~standard 属性访问是兼容的（Mastra toStandardSchema 会正确处理）
    inputSchema: resolveToolInputSchema(
      tool.parameters,
    ) as unknown as PublicSchema<unknown>,
    outputSchema: z.record(z.string(), z.unknown()),
    execute: async (inputData) => {
      // info 透传已验证的输入参数给现有工具 execute
      const result = await tool.execute(inputData as Record<string, unknown>);
      // info 统一包装为 { success, output } 结构，保证子智能体解析工具输出形态一致
      if (result && typeof result === 'object' && 'success' in result) {
        return result as Record<string, unknown>;
      }
      return { success: true, output: result };
    },
  });
}

// info 将主 Agent 工具池适配为 Mastra tool，支持白名单/黑名单裁剪
// info @param callerAgentTools 主 Agent 的工具池（callerAgent.getTools() / getCallerAgentTools()）
// info @param whitelist 工具名白名单（空=继承全部）
// info @param disabledTools 工具名黑名单（优先于白名单，命中即排除）
// info @param mcpWhitelist MCP server 白名单（空=继承全部 MCP 工具）
// info @param mcpMode MCP 模式（auto=自动，manual=仅白名单，disabled=禁用全部）
export function adaptAgentToolsToMastra(
  callerAgentTools: AnyAgentTool[],
  whitelist?: string[],
  disabledTools?: string[],
  mcpWhitelist?: string[],
  mcpMode?: McpMode,
): Record<string, MastraTool> {
  let filtered = callerAgentTools;

  // info 工具名黑名单裁剪（优先，命中即排除）
  if (disabledTools && disabledTools.length > 0) {
    const excludeSet = new Set(disabledTools);
    const beforeCount = filtered.length;
    filtered = filtered.filter((tool) => !excludeSet.has(tool.name));
    aiLogger.info(
      `[mastraToolAdapter] disabledTools: 排除 ${beforeCount - filtered.length} 个工具`,
    );
  }

  // info 工具名白名单裁剪（空 = 继承全部）
  if (whitelist && whitelist.length > 0) {
    const nameSet = new Set(whitelist);
    filtered = filtered.filter((tool) => nameSet.has(tool.name));
  }

  // info 硬禁止子→子：排除 spawn_subagent（无论白名单如何，子智能体不可调子智能体）
  filtered = filtered.filter((tool) => tool.name !== 'spawn_subagent');

  // info MCP 模式 disabled：排除全部 MCP 工具
  if (mcpMode === 'disabled') {
    const beforeCount = filtered.length;
    filtered = filtered.filter((tool) => extractMcpServerFromToolName(tool.name) === null);
    aiLogger.info(
      `[mastraToolAdapter] mcpMode=disabled: 排除 ${beforeCount - filtered.length} 个 MCP 工具`,
    );
    return toMastraTools(filtered);
  }

  // info MCP 模式 manual：仅保留白名单内的 MCP 工具，空白名单 = 不包含任何 MCP 工具
  if (mcpMode === 'manual') {
    const mcpSet = mcpWhitelist && mcpWhitelist.length > 0 ? new Set(mcpWhitelist) : new Set<string>();
    const beforeCount = filtered.length;
    filtered = filtered.filter((tool) => {
      const mcpServer = extractMcpServerFromToolName(tool.name);
      // info 非 MCP 工具保留；MCP 工具仅在白名单中才保留
      return mcpServer === null || mcpSet.has(mcpServer);
    });
    aiLogger.info(
      `[mastraToolAdapter] mcpMode=manual: 过滤后 ${filtered.length}/${beforeCount} 个工具`,
    );
    return toMastraTools(filtered);
  }

  // info MCP 模式 auto（默认）：MCP server 白名单过滤（空 = 继承全部 MCP 工具）
  if (mcpWhitelist && mcpWhitelist.length > 0) {
    const mcpSet = new Set(mcpWhitelist);
    filtered = filtered.filter((tool) => {
      const mcpServer = extractMcpServerFromToolName(tool.name);
      return mcpServer === null || mcpSet.has(mcpServer);
    });
  }

  return toMastraTools(filtered);
}

// info AnyAgentTool[] → Record<string, MastraTool> 转换
function toMastraTools(tools: AnyAgentTool[]): Record<string, MastraTool> {
  const result: Record<string, MastraTool> = {};
  for (const tool of tools) {
    result[tool.name] = toMastraTool(tool);
  }
  return result;
}
