// info 工具继承适配器 — 主 Agent 工具池（AnyAgentTool[]）→ Mastra tool
// info 子智能体工具运行时继承自调用它的主 Agent 工具池（含 base + 特定 + MCP 适配工具）
// info 支持工具名白名单 + MCP server 白名单裁剪
// info 非从全局 ToolRegistry 取工具（后者仅 9 个内置/meta 工具）

import { createTool } from '@mastra/core/tools';
import type { PublicSchema } from '@mastra/schema-compat/schema';
import { z } from 'zod';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { resolveToolInputSchema } from '../../../ai/tools/_shared/schemaResolver';
import { aiLogger } from '../../../logger';

// info Mastra tool 类型别名
type MastraTool = ReturnType<typeof createTool>;

// info 从工具名提取 MCP server 标识
// info 项目 MCP 工具命名格式：mcp__{serverName}__{toolName}（见 McpToolAdapter.buildToolName）
// info serverName 经 [^a-zA-Z0-9_-] 清洗，可含字母/数字/下划线/连字符；非 MCP 工具返回 null
function extractMcpServerFromToolName(toolName: string): string | null {
  const match = toolName.match(/^mcp__([a-zA-Z0-9_-]+)__/);
  return match ? match[1] : null;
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

// info 将主 Agent 工具池适配为 Mastra tool，支持白名单裁剪
// info @param callerAgentTools 主 Agent 的工具池（callerAgent.getTools() / getCallerAgentTools()）
// info @param whitelist 工具名白名单（SubagentConfig.tools，空=继承全部）
// info @param mcpWhitelist MCP server 白名单（SubagentConfig.mcpServers，空=继承全部 MCP 工具）
export function adaptAgentToolsToMastra(
  callerAgentTools: AnyAgentTool[],
  whitelist?: string[],
  mcpWhitelist?: string[],
): Record<string, MastraTool> {
  let filtered = callerAgentTools;

  // info 工具名白名单裁剪（空 = 继承全部）
  if (whitelist && whitelist.length > 0) {
    const nameSet = new Set(whitelist);
    filtered = filtered.filter((tool) => nameSet.has(tool.name));
  }

  // info 硬禁止子→子：排除 spawn_subagent（无论白名单如何，子智能体不可调子智能体）
  filtered = filtered.filter((tool) => tool.name !== 'spawn_subagent');

  // info MCP server 白名单过滤（空 = 继承全部 MCP 工具）
  // info 非 MCP 工具始终保留，MCP 工具按白名单过滤
  if (mcpWhitelist && mcpWhitelist.length > 0) {
    const mcpSet = new Set(mcpWhitelist);
    filtered = filtered.filter((tool) => {
      const mcpServer = extractMcpServerFromToolName(tool.name);
      // info 非 MCP 工具（mcpServer=null）保留；MCP 工具按白名单
      return mcpServer === null || mcpSet.has(mcpServer);
    });
  }

  // info AnyAgentTool → Mastra createTool 适配
  const result: Record<string, MastraTool> = {};
  for (const tool of filtered) {
    result[tool.name] = toMastraTool(tool);
  }

  aiLogger.info(
    `[mastraToolAdapter] 工具继承适配: 输入 ${callerAgentTools.length} 个，输出 ${Object.keys(result).length} 个`,
  );

  return result;
}
