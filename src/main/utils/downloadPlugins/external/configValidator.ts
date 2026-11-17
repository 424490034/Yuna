import type { DownloadPluginManifest } from '../types';

/** 最大配置字段数量 */
const MAX_CONFIG_FIELDS = 24;

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
const readString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (typeof value !== 'string') {
    throw new Error(`清单字段 ${field} 必须为字符串`);
  }
  if (!value.trim()) {
    throw new Error(`清单字段 ${field} 不能为空`);
  }
  if (value.length > maxLength) {
    throw new Error(`清单字段 ${field} 超过长度限制`);
  }
  if (value.includes('\0')) {
    throw new Error(`清单字段 ${field} 包含非法字符`);
  }
  return value;
};

/** 读取可选字符串 */
const readOptionalString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (value === undefined) {
    return '';
  }
  return readString(value, field, maxLength);
};

/**
 * 解析配置字段数组
 * @param value 原始配置
 * @returns 配置字段
 */
export const parseExternalConfig = (
  value: unknown,
): DownloadPluginManifest['config'] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('清单字段 config 必须为数组');
  }
  if (value.length > MAX_CONFIG_FIELDS) {
    throw new Error(`配置字段数量超过限制：${MAX_CONFIG_FIELDS}`);
  }
  value.forEach((field) => {
    if (!isRecord(field)) {
      throw new Error('配置字段必须为对象');
    }
    readString(field.key, 'config.key', 64);
    readString(field.label, 'config.label', 120);
    readOptionalString(field.description, 'config.description', 500);
    if (field.options !== undefined) {
      if (!Array.isArray(field.options) || field.options.length > 50) {
        throw new Error('配置选项数量不合法');
      }
    }
    const type = field.type;
    if (
      type !== 'string' &&
      type !== 'number' &&
      type !== 'boolean' &&
      type !== 'text' &&
      type !== 'select'
    ) {
      throw new Error(`配置字段类型不受支持：${String(type)}`);
    }
    if (
      (type === 'string' || type === 'text' || type === 'select') &&
      typeof field.defaultValue !== 'string'
    ) {
      throw new Error(`配置字段默认值不合法：${String(field.key)}`);
    }
    if (type === 'select') {
      const options = Array.isArray(field.options) ? field.options : [];
      if (
        !options.some(
          (option) =>
            isRecord(option) && option.value === field.defaultValue,
        )
      ) {
        throw new Error(`下拉默认值不在选项中：${String(field.key)}`);
      }
    }
  });
  return value as DownloadPluginManifest['config'];
};
