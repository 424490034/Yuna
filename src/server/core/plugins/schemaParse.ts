import type { PluginJsonSchema, PluginJsonSchemaType } from './types';

/** 允许的约束类型 */
const SCHEMA_TYPES: ReadonlySet<string> = new Set([
  'object',
  'array',
  'string',
  'number',
  'integer',
  'boolean',
]);

/** 每个约束对象允许的字段 */
const ALLOWED_KEYS: Record<PluginJsonSchemaType, ReadonlySet<string>> = {
  object: new Set(['type', 'properties', 'required', 'additionalProperties']),
  array: new Set(['type', 'items', 'minItems', 'maxItems']),
  string: new Set(['type', 'minLength', 'maxLength', 'enum']),
  number: new Set(['type', 'minimum', 'maximum', 'enum']),
  integer: new Set(['type', 'minimum', 'maximum', 'enum']),
  boolean: new Set(['type', 'enum']),
};

/** 最大嵌套深度 */
const MAX_SCHEMA_DEPTH = 8;

/** 单个对象最大属性数量 */
const MAX_PROPERTIES = 64;

/** 危险属性名 */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取有限数字 */
const readFiniteNumber = (value: unknown, field: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`schema ${field} 必须为有限数字`);
  }
  return value;
};

/** 读取非负整数 */
const readNonNegativeInteger = (value: unknown, field: string): number => {
  const number = readFiniteNumber(value, field);
  if (!Number.isInteger(number) || number < 0) {
    throw new Error(`schema ${field} 必须为非负整数`);
  }
  return number;
};

/** 读取枚举数组 */
const readEnum = (
  value: unknown,
  type: PluginJsonSchemaType,
): Array<string | number | boolean> => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 128) {
    throw new Error('schema enum 必须为非空数组且不超过 128 项');
  }
  return value.map((item) => {
    const valid =
      (type === 'string' && typeof item === 'string') ||
      ((type === 'number' || type === 'integer') &&
        typeof item === 'number' &&
        Number.isFinite(item)) ||
      (type === 'boolean' && typeof item === 'boolean');
    if (!valid) {
      throw new Error(`schema enum 取值与类型 ${type} 不匹配`);
    }
    return item as string | number | boolean;
  });
};

/** 解析对象约束 */
const parseObjectSchema = (
  value: Record<string, unknown>,
  schema: PluginJsonSchema,
  path: string,
  depth: number,
): void => {
  const propertiesValue = value.properties;
  if (propertiesValue !== undefined) {
    if (!isRecord(propertiesValue)) {
      throw new Error(`${path}.properties 必须为对象`);
    }
    const keys = Object.keys(propertiesValue);
    if (keys.length > MAX_PROPERTIES) {
      throw new Error(`${path}.properties 数量超过限制`);
    }
    const properties: Record<string, PluginJsonSchema> = {};
    keys.forEach((key) => {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new Error(`${path}.properties 包含危险属性：${key}`);
      }
      properties[key] = parsePluginJsonSchema(
        propertiesValue[key],
        `${path}.properties.${key}`,
        depth + 1,
      );
    });
    schema.properties = properties;
  }
  if (value.required !== undefined) {
    if (
      !Array.isArray(value.required) ||
      value.required.length > MAX_PROPERTIES
    ) {
      throw new Error(`${path}.required 必须为数组且不超过限制`);
    }
    const required = value.required.map((item) => {
      if (typeof item !== 'string' || !item) {
        throw new Error(`${path}.required 元素必须为非空字符串`);
      }
      return item;
    });
    if (schema.properties) {
      required.forEach((key) => {
        if (!schema.properties?.[key]) {
          throw new Error(`${path}.required 引用了未声明属性：${key}`);
        }
      });
    }
    schema.required = required;
  }
  if (value.additionalProperties !== undefined) {
    if (typeof value.additionalProperties !== 'boolean') {
      throw new Error(`${path}.additionalProperties 必须为布尔值`);
    }
    schema.additionalProperties = value.additionalProperties;
  }
};

/** 解析数组约束 */
const parseArraySchema = (
  value: Record<string, unknown>,
  schema: PluginJsonSchema,
  path: string,
  depth: number,
): void => {
  if (value.items !== undefined) {
    schema.items = parsePluginJsonSchema(value.items, `${path}.items`, depth + 1);
  }
  if (value.minItems !== undefined) {
    schema.minItems = readNonNegativeInteger(value.minItems, 'minItems');
  }
  if (value.maxItems !== undefined) {
    schema.maxItems = readNonNegativeInteger(value.maxItems, 'maxItems');
  }
  if (
    schema.minItems !== undefined &&
    schema.maxItems !== undefined &&
    schema.minItems > schema.maxItems
  ) {
    throw new Error(`${path}.minItems 不能大于 maxItems`);
  }
};

/** 解析标量约束 */
const parseScalarSchema = (
  value: Record<string, unknown>,
  schema: PluginJsonSchema,
  path: string,
): void => {
  if (schema.type === 'string') {
    if (value.minLength !== undefined) {
      schema.minLength = readNonNegativeInteger(value.minLength, 'minLength');
    }
    if (value.maxLength !== undefined) {
      schema.maxLength = readNonNegativeInteger(value.maxLength, 'maxLength');
    }
    if (
      schema.minLength !== undefined &&
      schema.maxLength !== undefined &&
      schema.minLength > schema.maxLength
    ) {
      throw new Error(`${path}.minLength 不能大于 maxLength`);
    }
  } else if (schema.type === 'number' || schema.type === 'integer') {
    if (value.minimum !== undefined) {
      schema.minimum = readFiniteNumber(value.minimum, 'minimum');
    }
    if (value.maximum !== undefined) {
      schema.maximum = readFiniteNumber(value.maximum, 'maximum');
    }
    if (
      schema.minimum !== undefined &&
      schema.maximum !== undefined &&
      schema.minimum > schema.maximum
    ) {
      throw new Error(`${path}.minimum 不能大于 maximum`);
    }
  }
  if (value.enum !== undefined) {
    schema.enum = readEnum(value.enum, schema.type);
  }
};

/**
 * 解析命令参数或结果约束
 * @param value 原始约束
 * @param path 字段路径
 * @param depth 当前深度
 * @returns 约束
 */
export const parsePluginJsonSchema = (
  value: unknown,
  path = 'schema',
  depth = 0,
): PluginJsonSchema => {
  if (depth > MAX_SCHEMA_DEPTH) {
    throw new Error(`${path} 嵌套层级超过限制`);
  }
  if (!isRecord(value)) {
    throw new Error(`${path} 必须为对象`);
  }
  if (typeof value.type !== 'string' || !SCHEMA_TYPES.has(value.type)) {
    throw new Error(`${path}.type 不受支持`);
  }
  const type = value.type as PluginJsonSchemaType;
  const allowed = ALLOWED_KEYS[type];
  Object.keys(value).forEach((key) => {
    if (!allowed.has(key)) {
      throw new Error(`${path} 包含未知字段：${key}`);
    }
  });
  const schema: PluginJsonSchema = { type };
  if (type === 'object') {
    parseObjectSchema(value, schema, path, depth);
  } else if (type === 'array') {
    parseArraySchema(value, schema, path, depth);
  } else {
    parseScalarSchema(value, schema, path);
  }
  return schema;
};
