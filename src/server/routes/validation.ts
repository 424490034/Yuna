import { HttpError } from '../core/errors';

/**
 * 校验请求体为对象
 * @param body 原始请求体
 * @returns 请求体对象
 */
export const readBodyObject = (body: unknown): Record<string, unknown> => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'INVALID_BODY', '请求体必须为 JSON 对象');
  }
  return body as Record<string, unknown>;
};

/**
 * 读取可选字符串字段
 * @param value 原始值
 * @param field 字段名
 * @returns 字符串或 undefined
 */
export const readOptionalString = (
  value: unknown,
  field: string,
): string | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_BODY', `${field} 必须为字符串`);
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
};

/**
 * 读取必填非空字符串字段
 * @param value 原始值
 * @param field 字段名
 * @returns 去空后的字符串
 */
export const readRequiredString = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, 'INVALID_BODY', `${field} 必须为非空字符串`);
  }
  return value.trim();
};

/**
 * 读取字符串数组字段
 * @param value 原始值
 * @param field 字段名
 * @returns 字符串数组
 */
export const readStringArray = (value: unknown, field: string): string[] => {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_BODY', `${field} 必须为数组`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') {
      throw new HttpError(400, 'INVALID_BODY', `${field} 的元素必须为字符串`);
    }
    return item;
  });
};

/**
 * 读取可选布尔字段
 * @param value 原始值
 * @param field 字段名
 * @returns 布尔值或 undefined
 */
export const readOptionalBoolean = (
  value: unknown,
  field: string,
): boolean | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'INVALID_BODY', `${field} 必须为布尔值`);
  }
  return value;
};

/**
 * 读取数字数组字段
 * @param value 原始值
 * @param field 字段名
 * @returns 数字数组
 */
export const readNumberArray = (value: unknown, field: string): number[] => {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_BODY', `${field} 必须为数组`);
  }
  return value.map((item) => {
    if (typeof item !== 'number' || !Number.isFinite(item)) {
      throw new HttpError(400, 'INVALID_BODY', `${field} 的元素必须为数字`);
    }
    return item;
  });
};

/**
 * 读取附加选项对象
 * @param value 原始值
 * @returns 选项对象
 */
export const readOptions = (
  value: unknown,
): Record<string, unknown> | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_BODY', 'options 必须为对象');
  }
  return value as Record<string, unknown>;
};

/**
 * 校验任务 GID
 * @param value 原始值
 * @returns 合法 GID
 */
export const readGid = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[0-9a-fA-F]{16}$/.test(value)) {
    throw new HttpError(400, 'INVALID_GID', '任务 GID 非法');
  }
  return value;
};
