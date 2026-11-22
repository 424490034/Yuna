import type {
  DownloadPluginOperationParamSchema,
  DownloadPluginOperationParamsSchema,
} from '../types';
import { isRecord, parseParamField } from './operationParamFieldValidator';

/** 最大参数字段数量 */
const MAX_PARAM_FIELDS = 32;

/** 允许的参数约束字段 */
const PARAMS_KEYS: ReadonlySet<string> = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
]);

/**
 * 解析任务操作参数约束
 * @param value 参数约束
 * @param field 字段路径
 * @returns 参数约束
 */
export const parseOperationParams = (
  value: unknown,
  field: string,
): DownloadPluginOperationParamsSchema => {
  if (!isRecord(value)) {
    throw new Error(`清单字段 ${field} 必须为对象`);
  }
  Object.keys(value).forEach((key) => {
    if (!PARAMS_KEYS.has(key)) {
      throw new Error(`清单字段 ${field} 包含未知字段：${key}`);
    }
  });
  if (value.type !== 'object') {
    throw new Error(`清单字段 ${field}.type 必须为 object`);
  }
  if (!isRecord(value.properties)) {
    throw new Error(`清单字段 ${field}.properties 必须为对象`);
  }
  const entries = Object.entries(value.properties);
  if (entries.length === 0) {
    throw new Error(`清单字段 ${field}.properties 至少包含一个字段`);
  }
  if (entries.length > MAX_PARAM_FIELDS) {
    throw new Error(`清单字段 ${field}.properties 字段数量超过限制`);
  }
  const properties: Record<string, DownloadPluginOperationParamSchema> = {};
  entries.forEach(([key, item]) => {
    properties[key] = parseParamField(item, `${field}.properties.${key}`);
  });
  const schema: DownloadPluginOperationParamsSchema = {
    type: 'object',
    properties,
  };
  if (value.required !== undefined) {
    if (!Array.isArray(value.required)) {
      throw new Error(`清单字段 ${field}.required 必须为数组`);
    }
    const seen = new Set<string>();
    value.required.forEach((item) => {
      if (typeof item !== 'string' || !properties[item]) {
        throw new Error(`清单字段 ${field}.required 引用了未知字段`);
      }
      if (seen.has(item)) {
        throw new Error(`清单字段 ${field}.required 字段重复`);
      }
      seen.add(item);
    });
    schema.required = [...seen];
  }
  if (value.additionalProperties !== undefined) {
    if (typeof value.additionalProperties !== 'boolean') {
      throw new Error(`清单字段 ${field}.additionalProperties 必须为布尔值`);
    }
    schema.additionalProperties = value.additionalProperties;
  }
  return schema;
};
