// info 内置工具配置值展示格式化工具

import type { BuiltinConfigField } from './builtinTools.types';

/**
 * 敏感值脱敏展示（空显示占位，非空保留前三字符打码）
 * @param value 原始值
 * @returns 脱敏文本
 */
export function maskSecret(value: unknown): string {
  const text = String(value ?? '');
  return text ? `${text.slice(0, 3)}****` : '—';
}

/**
 * 值展示格式化（布尔转开关文案、数组折行、空值占位）
 * @param field 配置字段定义
 * @param value 原始值
 * @param enabledText 开关开启文案
 * @param disabledText 开关关闭文案
 * @returns 展示文本
 */
export function formatDisplayValue(
  field: BuiltinConfigField,
  value: unknown,
  enabledText: string,
  disabledText: string,
): string {
  if (field.kind === 'switch') {
    return value === true ? enabledText : disabledText;
  }
  if (field.secret) {
    return maskSecret(value);
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? value.join('\n') : '—';
  }
  const text = String(value ?? '');
  return text || '—';
}
