import { PluginError } from './errors';
import type { PluginJsonSchema } from './types';

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 校验数值约束 */
const validateNumber = (
  schema: PluginJsonSchema,
  value: number,
  path: string,
  errors: string[],
): void => {
  if (schema.type === 'integer' && !Number.isInteger(value)) {
    errors.push(`${path} 必须为整数`);
  }
  if (schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${path} 不能小于 ${schema.minimum}`);
  }
  if (schema.maximum !== undefined && value > schema.maximum) {
    errors.push(`${path} 不能大于 ${schema.maximum}`);
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${path} 不在允许范围内`);
  }
};

/**
 * 校验约束值
 * @param schema 约束
 * @param value 实际值
 * @param path 字段路径
 * @param errors 错误列表
 * @returns 错误列表
 */
export const validatePluginJsonSchema = (
  schema: PluginJsonSchema,
  value: unknown,
  path = 'value',
  errors: string[] = [],
): string[] => {
  switch (schema.type) {
    case 'object': {
      if (!isRecord(value)) {
        errors.push(`${path} 必须为对象`);
        return errors;
      }
      const properties = schema.properties ?? {};
      (schema.required ?? []).forEach((key) => {
        if (!Object.prototype.hasOwnProperty.call(value, key)) {
          errors.push(`${path}.${key} 为必填字段`);
        }
      });
      Object.entries(value).forEach(([key, item]) => {
        const property = properties[key];
        if (property) {
          validatePluginJsonSchema(property, item, `${path}.${key}`, errors);
          return;
        }
        if (schema.additionalProperties !== true) {
          errors.push(`${path}.${key} 不是允许的字段`);
        }
      });
      return errors;
    }
    case 'array': {
      if (!Array.isArray(value)) {
        errors.push(`${path} 必须为数组`);
        return errors;
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        errors.push(`${path} 元素数量不能少于 ${schema.minItems}`);
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        errors.push(`${path} 元素数量不能多于 ${schema.maxItems}`);
      }
      if (schema.items) {
        value.forEach((item, index) => {
          validatePluginJsonSchema(
            schema.items as PluginJsonSchema,
            item,
            `${path}[${index}]`,
            errors,
          );
        });
      }
      return errors;
    }
    case 'string': {
      if (typeof value !== 'string') {
        errors.push(`${path} 必须为字符串`);
        return errors;
      }
      if (value.includes('\0')) {
        errors.push(`${path} 包含非法字符`);
      }
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        errors.push(`${path} 长度不能小于 ${schema.minLength}`);
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        errors.push(`${path} 长度不能大于 ${schema.maxLength}`);
      }
      if (schema.enum && !schema.enum.includes(value)) {
        errors.push(`${path} 不在允许范围内`);
      }
      return errors;
    }
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.push(`${path} 必须为数字`);
        return errors;
      }
      validateNumber(schema, value, path, errors);
      return errors;
    }
    case 'boolean': {
      if (typeof value !== 'boolean') {
        errors.push(`${path} 必须为布尔值`);
        return errors;
      }
      if (schema.enum && !schema.enum.includes(value)) {
        errors.push(`${path} 不在允许范围内`);
      }
      return errors;
    }
    default:
      errors.push(`${path} 约束类型不受支持`);
      return errors;
  }
};

/**
 * 断言约束值合法
 * @param schema 约束
 * @param value 实际值
 * @param code 错误码
 * @param label 字段标签
 * @returns 实际值
 */
export const assertPluginJsonSchema = (
  schema: PluginJsonSchema,
  value: unknown,
  code: 'PLUGIN_COMMAND_INVALID_ARGUMENTS' | 'PLUGIN_COMMAND_INVALID_RESULT',
  label: string,
): unknown => {
  const errors = validatePluginJsonSchema(schema, value);
  if (errors.length > 0) {
    throw new PluginError(
      code,
      code === 'PLUGIN_COMMAND_INVALID_ARGUMENTS' ? 400 : 502,
      `${label}不符合 schema：${errors.slice(0, 5).join('；')}`,
    );
  }
  return value;
};
