// info elicitation 表单纯核心：把 server 的 JSON Schema 子集拍平为 UI 字段并校验提交值
// info 不依赖 UI；渲染层只需消费字段描述并回传内容

import type {
  McpElicitFieldSchema,
  McpElicitOption,
  McpElicitRequest,
  McpElicitValue,
} from './dataPlane/types';

// info 拍平后的表单字段
export interface McpElicitFieldDescriptor {
  key: string;
  type: McpElicitFieldSchema['type'];
  title?: string;
  description?: string;
  required: boolean;
  options?: McpElicitOption[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  format?: McpElicitFieldSchema['format'];
  default?: McpElicitValue;
}

// info 字段错误
export interface McpElicitFieldError {
  field: string;
  message: string;
}

// info 校验结果
export type McpElicitValidationResult =
  | { ok: true; content: Record<string, McpElicitValue> }
  | { ok: false; errors: McpElicitFieldError[] };

// info 由 schema 推导可选值
function optionsOf(schema: McpElicitFieldSchema): McpElicitOption[] | undefined {
  if (schema.enum) return schema.enum.map((value) => ({ value, label: value }));
  if (schema.oneOf) {
    return schema.oneOf.map((item) => ({ value: item.const, label: item.title ?? item.const }));
  }
  if (schema.items?.enum) return schema.items.enum.map((value) => ({ value, label: value }));
  if (schema.items?.anyOf) {
    return schema.items.anyOf.map((item) => ({ value: item.const, label: item.title ?? item.const }));
  }
  return undefined;
}

// info 拍平表单字段
export function flattenElicitSchema(request: McpElicitRequest): McpElicitFieldDescriptor[] {
  const required = new Set(request.requestedSchema.required ?? []);
  return Object.entries(request.requestedSchema.properties).map(([key, schema]) => ({
    key,
    type: schema.type,
    required: required.has(key),
    ...(schema.title ? { title: schema.title } : {}),
    ...(schema.description ? { description: schema.description } : {}),
    ...(optionsOf(schema) ? { options: optionsOf(schema) } : {}),
    ...(schema.minimum !== undefined ? { minimum: schema.minimum } : {}),
    ...(schema.maximum !== undefined ? { maximum: schema.maximum } : {}),
    ...(schema.minLength !== undefined ? { minLength: schema.minLength } : {}),
    ...(schema.maxLength !== undefined ? { maxLength: schema.maxLength } : {}),
    ...(schema.minItems !== undefined ? { minItems: schema.minItems } : {}),
    ...(schema.maxItems !== undefined ? { maxItems: schema.maxItems } : {}),
    ...(schema.format ? { format: schema.format } : {}),
    ...(schema.default !== undefined ? { default: schema.default } : {}),
  }));
}

// info 判断字符串格式
function formatMatches(format: McpElicitFieldSchema['format'], value: string): boolean {
  switch (format) {
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    case 'uri':
      return /^[a-z][a-z0-9+.-]*:/i.test(value);
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(value);
    case 'date-time':
      return !Number.isNaN(Date.parse(value));
    default:
      return true;
  }
}

// info 校验单个字段；返回错误消息或 undefined
function validateField(
  schema: McpElicitFieldSchema,
  value: McpElicitValue | undefined,
): string | undefined {
  if (schema.type === 'string') {
    if (typeof value !== 'string') return '需要字符串';
    if (schema.minLength !== undefined && value.length < schema.minLength) return `长度不能小于 ${schema.minLength}`;
    if (schema.maxLength !== undefined && value.length > schema.maxLength) return `长度不能大于 ${schema.maxLength}`;
    if (schema.enum && !schema.enum.includes(value)) return '不在可选范围内';
    if (schema.oneOf && !schema.oneOf.some((item) => item.const === value)) return '不在可选范围内';
    if (schema.format && !formatMatches(schema.format, value)) return '格式不正确';
    return undefined;
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '需要数字';
    if (schema.type === 'integer' && !Number.isInteger(value)) return '需要整数';
    if (schema.minimum !== undefined && value < schema.minimum) return `不能小于 ${schema.minimum}`;
    if (schema.maximum !== undefined && value > schema.maximum) return `不能大于 ${schema.maximum}`;
    return undefined;
  }
  if (schema.type === 'boolean') {
    return typeof value === 'boolean' ? undefined : '需要布尔值';
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return '需要数组';
    if (schema.minItems !== undefined && value.length < schema.minItems) return `至少 ${schema.minItems} 项`;
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return `至多 ${schema.maxItems} 项`;
    const allowed = schema.items?.enum ?? schema.items?.anyOf?.map((item) => item.const);
    if (allowed && !value.every((item) => allowed.includes(item))) return '包含不可选的值';
    return undefined;
  }
  return undefined;
}

// info 校验提交内容；失败时返回字段错误供 UI 保留草稿
export function validateElicitContent(
  request: McpElicitRequest,
  content: Record<string, unknown>,
): McpElicitValidationResult {
  const required = new Set(request.requestedSchema.required ?? []);
  const errors: McpElicitFieldError[] = [];
  const normalized: Record<string, McpElicitValue> = {};
  for (const [key, schema] of Object.entries(request.requestedSchema.properties)) {
    const raw = content[key];
    const missing = raw === undefined || (typeof raw === 'string' && raw.trim() === '');
    if (missing) {
      if (required.has(key)) errors.push({ field: key, message: '必填' });
      continue;
    }
    const message = validateField(schema, raw as McpElicitValue);
    if (message) {
      errors.push({ field: key, message });
      continue;
    }
    normalized[key] = raw as McpElicitValue;
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, content: normalized };
}
