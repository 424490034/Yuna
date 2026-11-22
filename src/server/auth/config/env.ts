/** 默认请求超时 */
export const DEFAULT_TIMEOUT_MS = 10000;

/**
 * 解析布尔环境变量
 * @param raw 原始值
 * @param fallback 默认值
 * @param name 变量名
 * @returns 布尔值
 */
export const parseBool = (
  raw: string | undefined,
  fallback: boolean,
  name: string,
): boolean => {
  const value = (raw || '').trim().toLowerCase();
  if (!value) {
    return fallback;
  }
  if (['1', 'true', 'yes', 'on'].includes(value)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(value)) {
    return false;
  }
  throw new Error(`${name} 非法：${raw}`);
};

/**
 * 解析正整数环境变量
 * @param raw 原始值
 * @param fallback 默认值
 * @param name 变量名
 * @returns 正整数
 */
export const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  name: string,
): number => {
  const value = (raw || '').trim();
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} 非法：${raw}`);
  }
  return parsed;
};

/**
 * 解析逗号分隔列表
 * @param raw 原始值
 * @returns 列表
 */
export const parseList = (raw: string | undefined): string[] =>
  (raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

/**
 * 解析枚举配置
 * @param raw 原始值
 * @param allowed 允许值
 * @param fallback 默认值
 * @param name 变量名
 * @returns 枚举值
 */
export const parseEnum = <T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  fallback: T,
  name: string,
): T => {
  const value = (raw || '').trim();
  if (!value) {
    return fallback;
  }
  if ((allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new Error(`${name} 非法：${value}`);
};

/**
 * 脱敏地址，仅保留协议与主机
 * @param raw 原始地址
 * @returns 脱敏地址
 */
export const redactUrl = (raw: string): string => {
  try {
    const parsed = new URL(raw);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '非法地址';
  }
};
