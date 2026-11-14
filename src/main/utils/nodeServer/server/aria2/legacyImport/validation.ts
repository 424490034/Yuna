/** 请求体记录 */
export type RequestRecord = Record<string, unknown>;

/**
 * 判断是否为普通对象
 * @param value 待判断值
 * @returns 是否为记录
 */
export const isRecord = (value: unknown): value is RequestRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 读取必填字符串
 * @param value 原始值
 * @param field 字段名
 * @returns 字符串
 */
export const readString = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`legacyImport.errors.invalidPayload:${field}`);
  }
  return value.trim();
};

/**
 * 读取可选字符串数组
 * @param value 原始值
 * @param field 字段名
 * @returns 字符串数组
 */
export const readStringArray = (
  value: unknown,
  field: string,
): string[] => {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`legacyImport.errors.invalidPayload:${field}`);
  }
  return value as string[];
};
