// info 工具参数 schema 解析器 — 统一处理 AnyAgentTool.parameters 的多种形态
// info AnyAgentTool.parameters 类型为 unknown，可能为：Zod schema / AI SDK Schema 包装 / 纯 JSON Schema / 其他
// info AI SDK 在内部会调用 asSchema(tool.inputSchema).jsonSchema 提取 JSON Schema 给模型
// info Mastra 的 createTool 内部会调用 toStandardSchema(inputSchema) 包裹为 AiSdkSchemaWrapper
// info AiSdkSchemaWrapper 通过 this.#schema.jsonSchema / this.#schema.validate 访问底层 schema
// info 因此 inputSchema 必须是 AI SDK Schema 包装对象（由 asSchema() / jsonSchema() 返回）
// info 直接传 Zod schema 或纯 JSON Schema 对象会导致 asSchema 走到 schema() 分支抛 "schema is not a function"

import { asSchema, jsonSchema } from 'ai';
import { z } from 'zod';
import { aiLogger } from '../../../logger';

// info 检测是否为 Zod schema（v3/v4）
// info Zod v4 通过 ~standard 暴露（defineLazy 定义），Zod v3 通过 _def/safeParse 暴露
export function isZodSchema(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return (
    '~standard' in value ||
    (typeof (value as { safeParse?: unknown }).safeParse === 'function' &&
      '_def' in value)
  );
}

// info 检测是否为 AI SDK Schema 包装对象（由 asSchema()/jsonSchema() 返回）
// info 必须同时含 jsonSchema 和 validate（jsonSchema() 无 validate 时也会写入 undefined 属性）
export function isAiSdkSchemaWrapper(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return 'jsonSchema' in value && 'validate' in value;
}

// info 检测是否为纯 JSON Schema 对象（MCP 工具 / 历史代码）
export function isPlainJsonSchema(
  parameters: unknown,
): parameters is Record<string, unknown> {
  return (
    parameters !== null &&
    typeof parameters === 'object' &&
    !Array.isArray(parameters) &&
    ('type' in parameters || 'properties' in parameters)
  );
}

// info 解析 AnyAgentTool.parameters → AI SDK Schema 包装对象
// info 处理顺序：Zod → asSchema() 转换；AI SDK Schema 包装 → asSchema() 透传；纯 JSON Schema → jsonSchema() 包装；兜底 → z.object({})
// info @param parameters 工具参数定义（可能是 Zod/AI SDK Schema 包装/纯 JSON Schema）
// info @returns AI SDK Schema 包装对象（含 jsonSchema 和 validate 属性），跨包 unique symbol 类型差异在调用点断言处理
export function resolveToolInputSchema(
  parameters: unknown,
): ReturnType<typeof asSchema> {
  // info Zod schema → 经 asSchema() 转为 AI SDK Schema 包装（保留 validate + jsonSchema）
  if (isZodSchema(parameters)) {
    return asSchema(parameters as Parameters<typeof asSchema>[0]);
  }
  // info 已是 AI SDK Schema 包装 → 经 asSchema() 透传（asSchema 对已包装对象会原样返回）
  if (isAiSdkSchemaWrapper(parameters)) {
    return asSchema(parameters as Parameters<typeof asSchema>[0]);
  }
  // info 纯 JSON Schema → 经 jsonSchema() 包装为 AI SDK Schema
  if (isPlainJsonSchema(parameters)) {
    return jsonSchema(parameters);
  }
  // info 兜底：宽松 z.object({}) 让模型看到空参数定义（避免阻塞）
  aiLogger.warn(
    `[schemaResolver] 无法识别的 parameters 类型，降级为 z.object({}): ${typeof parameters}`,
  );
  return asSchema(z.object({}));
}

// info 从 AI SDK Schema 包装对象中提取纯 JSON Schema 内容
// info 用于 normalizer（normalizeZaiSchema/normalizeOpenAIStrictCompatSchema）前的预处理
// info normalizer 期望纯 JSON Schema 对象，传入 jsonSchema(...) 包装对象会导致 Object.entries 遍历包装属性而非 schema 内容
// info @param schema 可能是 AI SDK Schema 包装对象 / 纯 JSON Schema / 其他
// info @returns 纯 JSON Schema 对象（如果输入是包装对象则提取 .jsonSchema，否则原样返回）
export function extractJsonSchemaContent(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') {
    return schema;
  }
  // info 检测 AI SDK Schema 包装对象（有 jsonSchema 和 validate 属性，但无 ~standard/safeParse/_def）
  if ('jsonSchema' in schema && 'validate' in schema && !isZodSchema(schema)) {
    try {
      const wrapper = schema as { jsonSchema: unknown };
      const content = wrapper.jsonSchema;
      // info 如果 content 仍是函数（lazy schema），调用它
      if (typeof content === 'function') {
        return (content as () => unknown)();
      }
      return content;
    } catch {
      return schema;
    }
  }
  return schema;
}
