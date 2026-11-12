/**
 * subagentSchemaCore — 子代理输出 schema 归一与轻量校验（纯函数）。
 * 支持常用 JSON Schema 关键字：type/required/properties/items/enum。
 * strict 模式校验失败时按 permissive 模式保留解析结果并标注回退。
 */

import { parseSubagentStructuredOutput } from './subagentOutputCore';

/** 输出 schema 模式 */
export type SubagentSchemaMode = 'strict' | 'permissive';

/** 结构化结果应用结果 */
export interface SubagentSchemaApplyResult {
  /** 解析出的结构化结果（无法解析时缺省） */
  structuredResult?: unknown;
  /** 严格模式校验失败并回退宽松模式 */
  schemaFallback: boolean;
}

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 归一输出 schema：对象原样返回，JSON 字符串解析后返回，其余返回 undefined */
export function normalizeOutputSchema(value: unknown): Record<string, unknown> | undefined {
  if (isRecord(value)) {
    return value;
  }
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** 归一 schema 模式：仅 strict 为严格模式，其余回落 permissive */
export function normalizeSchemaMode(value: unknown): SubagentSchemaMode {
  return value === 'strict' ? 'strict' : 'permissive';
}

/** 校验单个值是否符合 schema */
function validateValue(value: unknown, schema: Record<string, unknown>, path: string): string | null {
  const expected = typeof schema.type === 'string' ? schema.type : '';
  if (expected === 'object') {
    if (!isRecord(value)) {
      return `${path} 应为对象`;
    }
    const properties = isRecord(schema.properties) ? schema.properties : {};
    const required = Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === 'string')
      : [];
    for (const key of required) {
      if (!(key in value)) {
        return `${path}.${key} 缺失`;
      }
    }
    for (const [key, childSchema] of Object.entries(properties)) {
      if (!(key in value) || !isRecord(childSchema)) {
        continue;
      }
      const error = validateValue(value[key], childSchema, `${path}.${key}`);
      if (error) {
        return error;
      }
    }
    return null;
  }
  if (expected === 'array') {
    if (!Array.isArray(value)) {
      return `${path} 应为数组`;
    }
    if (isRecord(schema.items)) {
      for (let index = 0; index < value.length; index += 1) {
        const error = validateValue(value[index], schema.items, `${path}[${index}]`);
        if (error) {
          return error;
        }
      }
    }
    return null;
  }
  if (expected === 'string' && typeof value !== 'string') {
    return `${path} 应为字符串`;
  }
  if (expected === 'number' && typeof value !== 'number') {
    return `${path} 应为数字`;
  }
  if (expected === 'integer' && (!Number.isInteger(value) || typeof value !== 'number')) {
    return `${path} 应为整数`;
  }
  if (expected === 'boolean' && typeof value !== 'boolean') {
    return `${path} 应为布尔值`;
  }
  if (expected === 'null' && value !== null) {
    return `${path} 应为 null`;
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => item === value)) {
    return `${path} 不在允许取值内`;
  }
  return null;
}

/** 按 JSON Schema 校验值，返回首个错误文案或 null */
export function validateAgainstOutputSchema(
  value: unknown,
  schema: Record<string, unknown>,
): string | null {
  return validateValue(value, schema, '结果');
}

/**
 * 按模式解析并校验子代理最终输出。
 * strict 校验失败时保留宽松解析结果并标记 schemaFallback。
 * @param params 输出文本、schema 与模式
 */
export function applySubagentOutputValidation(params: {
  text: string;
  schema: Record<string, unknown> | undefined;
  mode: SubagentSchemaMode;
}): SubagentSchemaApplyResult {
  const parsed = params.text ? parseSubagentStructuredOutput(params.text) : null;
  if (parsed === null) {
    return { schemaFallback: false };
  }
  if (!params.schema || params.mode !== 'strict') {
    return { structuredResult: parsed, schemaFallback: false };
  }
  const error = validateAgainstOutputSchema(parsed, params.schema);
  if (error) {
    return { structuredResult: parsed, schemaFallback: true };
  }
  return { structuredResult: parsed, schemaFallback: false };
}
