// info Meta-tool: tool_search — 按命名空间/关键词发现延迟工具
// info 当工具集被延迟曝光拆分后，模型通过本工具发现 deferred 工具的名称和简述
// info per-request 构造，闭包捕获延迟名称集合；不注册到长生命周期的 ToolRegistry
// info 对齐 cherry-studio meta/toolSearch.ts

import { type Tool, tool } from 'ai';
import { z } from 'zod';

import type { ToolRegistry } from '../ToolRegistry';
import { serializeToolSchema } from './schemaStub';

// info tool_search 工具名常量
// info 用于检测 ToolSet 是否启用了延迟曝光（tool_search 存在说明 meta-tools 已注册）
export const TOOL_SEARCH_TOOL_NAME = 'tool_search';

// info 创建 tool_search meta-tool（per-request 工厂）
// info @param registry 进程级工具注册表
// info @param deferredNames 本请求被延迟的工具名称集合（仅暴露延迟工具，内联工具已在 ToolSet 中无需重复）
// info @param inspectedNames per-request 共享签名查看账本（verbose 模式序列化 schema 成功时记入，省一次 inspect 往返）
export function createToolSearchTool(
  registry: ToolRegistry,
  deferredNames: ReadonlySet<string>,
  inspectedNames: Set<string>,
): Tool {
  return tool({
    description:
      'Discover available tools by namespace. This is tool discovery (NOT web search). Tools are ' +
      'grouped by domain (web, kb, mcp:gmail, ...). Omit `query` to browse all. Inspect a name ' +
      'returned here with `tool_inspect`, then call it with `tool_invoke`.',
    inputSchema: z.object({
      query: z
        .string()
        .optional()
        .describe('Substring match against tool name, description, and namespace (case-insensitive)'),
      namespace: z.string().optional().describe('Restrict the result to a single namespace'),
      verbose: z
        .boolean()
        .optional()
        .default(false)
        .describe('Include each tool full input schema in the result (more tokens)'),
    }),
    execute: async ({ query, namespace, verbose }) => {
      const grouped = registry.getByNamespace({ query, namespace });
      const matchedNamespaces: Array<{
        namespace: string;
        tools: Array<{ name: string; description: string; inputSchema?: unknown }>;
      }> = [];

      for (const [ns, entries] of grouped) {
        // info 仅暴露延迟工具 — 内联工具已在请求 ToolSet 中，搜索结果中重复是噪声
        const filtered = entries.filter((e) => deferredNames.has(e.name));
        if (filtered.length === 0) continue;
        const tools = await Promise.all(
          filtered.map(async (e) => {
            if (!verbose) {
              return { name: e.name, description: e.description };
            }
            // info verbose 模式向模型展示完整 input schema — 模型已"看过"签名
            // info 记入共享账本，第一次 tool_invoke 不被 Guard A 弹回（延迟工具清单已承诺此行为）
            // info 仅 schema 序列化成功时才记录：序列化失败（undefined）说明签名未真正展示，首次 invoke 仍需弹回
            const inputSchema = await serializeToolSchema(e.tool.inputSchema);
            if (inputSchema !== undefined) {
              inspectedNames.add(e.name);
            }
            return {
              name: e.name,
              description: e.description,
              inputSchema,
            };
          }),
        );
        matchedNamespaces.push({ namespace: ns, tools });
      }
      return { matchedNamespaces };
    },
    // info 以紧凑命名空间清单而非嵌套 JSON 呈现 — 更少 token，模型更易扫描工具名
    // info 工具名原样输出，可直接传给 tool_inspect / tool_invoke
    toModelOutput: ({ output }) => ({
      type: 'text' as const,
      value: formatSearchForModel(output),
    }),
  });
}

// info 格式化搜索结果为紧凑命名空间清单文本
function formatSearchForModel(output: {
  matchedNamespaces: Array<{
    namespace: string;
    tools: Array<{ name: string; description: string; inputSchema?: unknown }>;
  }>;
}): string {
  if (output.matchedNamespaces.length === 0) {
    return 'No tools matched. Broaden `query`, or omit it to browse all namespaces.';
  }
  const lines: string[] = [];
  for (const group of output.matchedNamespaces) {
    lines.push(group.namespace);
    for (const t of group.tools) {
      lines.push(`  - ${t.name} — ${t.description}`);
      if (t.inputSchema !== undefined) {
        lines.push(`    input: ${JSON.stringify(t.inputSchema)}`);
      }
    }
  }
  return lines.join('\n');
}
