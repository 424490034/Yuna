// info 内部 ToolDefinition → AI SDK 工具集适配
// info AI SDK 以 inputSchema 暴露入参 JSON Schema；直接用 schema 字段会让模型看到空参数

import type { ToolSet } from 'ai';
import type { ToolDefinition } from './mainTools';

/**
 * 把内部工具定义转换为 AI SDK 工具集（模型侧可见完整参数 schema）。
 * @param tools 内部工具定义列表
 * @returns AI SDK 工具集（name → { description, inputSchema, execute }）
 */
export function toAiToolSet(tools: readonly ToolDefinition[]): ToolSet {
  /** 逐项适配：schema 字段改名为 inputSchema */
  const entries = tools.map(
    (tool) =>
      [
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.schema,
          execute: tool.execute,
        },
      ] as const,
  );
  return Object.fromEntries(entries) as ToolSet;
}

