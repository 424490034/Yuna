import { t } from '../../../i18n';
import type {
  DownloadPluginOperationParamSchema,
  DownloadPluginOperationParamsSchema,
} from '../../../../../../../main/utils/downloadPlugins/types';

/** 参数归一化结果 */
export interface OperationParamsNormalization {
  /** 归一化参数 */
  values: Record<string, string | number | boolean>;
  /** 错误信息 */
  errors: string[];
}

/**
 * 从枚举匹配原始值
 * @param field 参数字段
 * @param raw 原始值
 * @returns 匹配值
 */
const resolveEnumValue = (
  field: DownloadPluginOperationParamSchema,
  raw: unknown,
): string | number | boolean | undefined => {
  const candidates = field.enum ?? [];
  return candidates.find((item) => {
    if (raw === item) {
      return true;
    }
    if (typeof raw === 'string') {
      return JSON.stringify(item) === raw || String(item) === raw;
    }
    return false;
  });
};

/**
 * 按字段类型转换参数值
 * @param field 参数字段
 * @param raw 原始值
 * @returns 转换值
 */
const resolveValue = (
  field: DownloadPluginOperationParamSchema,
  raw: unknown,
): string | number | boolean | undefined => {
  if (field.enum && field.enum.length > 0) {
    return resolveEnumValue(field, raw);
  }
  if (field.type === 'boolean') {
    if (typeof raw === 'boolean') {
      return raw;
    }
    if (raw === 'true' || raw === 'false') {
      return raw === 'true';
    }
    return undefined;
  }
  if (field.type === 'number' || field.type === 'integer') {
    const value = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(value)) {
      return undefined;
    }
    return field.type === 'integer' && !Number.isInteger(value)
      ? undefined
      : value;
  }
  return typeof raw === 'string' ? raw : undefined;
};

/**
 * 归一化并校验操作参数
 * @param schema 参数约束
 * @param raw 原始表单值
 * @returns 归一化结果
 */
export const normalizeOperationParams = (
  schema: DownloadPluginOperationParamsSchema | undefined,
  raw: Record<string, unknown>,
): OperationParamsNormalization => {
  const values: Record<string, string | number | boolean> = {};
  const errors: string[] = [];
  if (!schema) {
    return { values, errors };
  }
  const required = new Set(schema.required ?? []);
  Object.entries(schema.properties).forEach(([key, field]) => {
    const label = field.title ?? key;
    const rawValue = raw[key];
    if (rawValue === undefined || rawValue === null || rawValue === '') {
      if (required.has(key)) {
        errors.push(t("Field {0} is required", { "0": label }));
      }
      return;
    }
    const value = resolveValue(field, rawValue);
    if (value === undefined) {
      errors.push(t("Field {0} value is invalid", { "0": label }));
      return;
    }
    if (
      typeof value === 'number' &&
      typeof field.minimum === 'number' &&
      value < field.minimum
    ) {
      errors.push(
        t("Field {0} must be at least {1}", {
          "0": label,
          "1": field.minimum,
        }),
      );
      return;
    }
    if (
      typeof value === 'number' &&
      typeof field.maximum === 'number' &&
      value > field.maximum
    ) {
      errors.push(
        t("Field {0} must be at most {1}", {
          "0": label,
          "1": field.maximum,
        }),
      );
      return;
    }
    if (typeof value === 'string') {
      if (
        typeof field.minLength === 'number' &&
        value.length < field.minLength
      ) {
        errors.push(
          t("Field {0} length must be at least {1}", {
            "0": label,
            "1": field.minLength,
          }),
        );
        return;
      }
      if (
        typeof field.maxLength === 'number' &&
        value.length > field.maxLength
      ) {
        errors.push(
          t("Field {0} length must be at most {1}", {
            "0": label,
            "1": field.maxLength,
          }),
        );
        return;
      }
    }
    values[key] = value;
  });
  return { values, errors };
};
