// info meta-tools 共享的 JSDoc 签名构建器
// info tool_inspect 返回该签名作为文档；tool_invoke 在拒绝消息中回传该签名
// info 让跳过 inspect（或参数猜错）的模型在一次往返内拿到准确签名
// info 对齐 cherry-studio meta/schemaStub.ts

import { asSchema } from 'ai';

import type { ToolEntry } from '../types';
import { schemaToJSDoc } from './formatJsDoc';

// info 将工具的 inputSchema 归一化为标准 JSONSchema
// info 工具可能携带 Zod schema 或 jsonSchema() 包装（如 MCP 工具）
// info asSchema(...).jsonSchema 是模型实际看到的内联 schema 形态
// info 任何失败返回 undefined，使签名降级为仅 description
export async function serializeToolSchema(schema: unknown): Promise<unknown> {
  if (!schema) return undefined;
  try {
    return await asSchema(schema as Parameters<typeof asSchema>[0]).jsonSchema;
  } catch {
    return undefined;
  }
}

// info 构建注册工具的 JSDoc 签名 — tool_inspect 返回的文本
export async function buildToolStub(entry: ToolEntry): Promise<string> {
  const inputSchema = await serializeToolSchema(entry.tool.inputSchema);
  return schemaToJSDoc(entry.name, entry.description, inputSchema);
}
