import { MDXP_ERRORS } from './mdxpProtocol';
import { MdxpError } from './mdxpTypes';

/**
 * 读取参数对象
 * @param params 原始参数
 * @returns 参数对象
 */
export const readParams = (params: unknown): Record<string, unknown> => {
  if (params === undefined || params === null) {
    return {};
  }
  if (typeof params !== 'object' || Array.isArray(params)) {
    throw new MdxpError(MDXP_ERRORS.invalidParams, '参数必须为对象', 400);
  }
  return params as Record<string, unknown>;
};

/**
 * 读取可选字符串
 * @param params 参数对象
 * @param key 字段名
 * @returns 字符串或 undefined
 */
export const readOptionalString = (
  params: Record<string, unknown>,
  key: string,
): string | undefined => {
  const value = params[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new MdxpError(MDXP_ERRORS.invalidParams, `${key} 必须为字符串`, 400);
  }
  return value;
};

/**
 * 读取任务标识
 * @param params 参数对象
 * @returns 任务标识
 */
export const readTaskId = (params: Record<string, unknown>): string => {
  const value =
    readOptionalString(params, 'taskId') ?? readOptionalString(params, 'id');
  const taskId = typeof value === 'string' ? value.trim() : '';
  if (!taskId || taskId.length > 128) {
    throw new MdxpError(MDXP_ERRORS.invalidParams, '缺少有效任务标识', 400);
  }
  return taskId;
};

/**
 * 读取可选整数
 * @param params 参数对象
 * @param key 字段名
 * @param fallback 默认值
 * @param min 最小值
 * @returns 整数值
 */
export const readOptionalInteger = (
  params: Record<string, unknown>,
  key: string,
  fallback: number,
  min: number,
): number => {
  const value = params[key];
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new MdxpError(
      MDXP_ERRORS.invalidParams,
      `${key} 必须为不小于 ${min} 的整数`,
      400,
    );
  }
  return value;
};
