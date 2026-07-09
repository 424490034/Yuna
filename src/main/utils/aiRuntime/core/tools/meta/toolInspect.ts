// info Meta-tool: tool_inspect — 返回工具的 JSDoc 签名（描述 + 参数形状）
// info 可选步骤 — tool_invoke 在未查看签名的工具上也会返回相同签名
// info 但先 inspect 可让模型确认参数而无需 guess-and-retry 往返
// info 对齐 cherry-studio meta/toolInspect.ts

import { type Tool, tool } from 'ai';
import { z } from 'zod';

import type { ToolRegistry } from '../ToolRegistry';
import { buildToolStub } from './schemaStub';

// info tool_inspect 工具名常量
export const TOOL_INSPECT_TOOL_NAME = 'tool_inspect';

// info 创建 tool_inspect meta-tool（per-request 工厂）
// info @param registry 进程级工具注册表
// info @param allowedNames per-request 允许的工具名称集合（限制 inspect 范围，避免探测被排除的工具）
// info @param inspectedNames per-request 共享签名查看账本（成功 inspect 后记入，tool_invoke Guard A 读取）
export function createToolInspectTool(
  registry: ToolRegistry,
  allowedNames: ReadonlySet<string>,
  inspectedNames: Set<string>,
): Tool {
  return tool({
    description:
      'Get a single tool signature as a JSDoc stub — its description and parameter shapes. ' +
      'Use it before `tool_invoke` to confirm parameter names and shapes and avoid a guess-and-retry.',
    inputSchema: z.object({
      name: z.string().describe('Tool name as returned by tool_search'),
    }),
    execute: async ({ name }) => {
      // info allowedNames 越权防护
      if (!allowedNames.has(name)) {
        throw new Error(`Tool not available in this request: ${name}`);
      }
      const entry = registry.getByName(name);
      if (!entry) {
        throw new Error(`Tool not found: ${name}`);
      }
      const stub = await buildToolStub(entry);
      // info 成功 inspect 后记入共享账本，tool_invoke Guard A 不再弹回
      inspectedNames.add(name);
      return stub;
    },
    // info 签名是文档而非数据 — 以纯文本而非 JSON 引号字符串呈现给模型
    toModelOutput: ({ output }) => ({ type: 'text' as const, value: output }),
  });
}
