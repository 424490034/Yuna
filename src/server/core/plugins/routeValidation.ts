import { HttpError } from '../errors';
import type { PluginGrantsMap } from '../../../main/utils/downloadPlugins/types';
import type { PluginInstallOptions } from './types';

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 读取布尔字段
 * @param value 原始值
 * @param field 字段名
 * @param fallback 默认值
 * @returns 布尔值
 */
export const readBoolean = (
  value: unknown,
  field: string,
  fallback: boolean,
): boolean => {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'INVALID_PLUGIN_BODY', `${field} 必须为布尔值`);
  }
  return value;
};

/**
 * 读取授予记录
 * @param value 原始值
 * @returns 授予记录
 */
export const readGrants = (
  value: unknown,
): PluginGrantsMap | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new HttpError(400, 'INVALID_PLUGIN_BODY', 'grants 必须为对象');
  }
  const grants: PluginGrantsMap = {};
  Object.entries(value).forEach(([permission, state]) => {
    if (!permission || (state !== 'granted' && state !== 'denied')) {
      throw new HttpError(
        400,
        'INVALID_PLUGIN_BODY',
        `grants.${permission} 必须为 granted 或 denied`,
      );
    }
    grants[permission] = state;
  });
  return grants;
};

/**
 * 读取安装选项
 * @param body 请求体
 * @returns 安装选项
 */
export const readInstallOptions = (
  body: Record<string, unknown>,
): PluginInstallOptions => ({
  requireConsent: readBoolean(body.requireConsent, 'requireConsent', false),
  confirm: readBoolean(body.confirm, 'confirm', false),
  grants: readGrants(body.grants),
});

/**
 * 读取插件标识
 * @param value 原始值
 * @returns 插件标识
 */
export const readPluginId = (value: unknown): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, 'INVALID_PLUGIN_BODY', 'pluginId 必须为非空字符串');
  }
  return value.trim();
};

/**
 * 读取命令名
 * @param value 原始值
 * @returns 命令名
 */
export const readCommandName = (value: unknown): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, 'INVALID_PLUGIN_BODY', 'name 必须为非空字符串');
  }
  const name = value.trim();
  if (name.length > 200 || !name.includes('.')) {
    throw new HttpError(
      400,
      'INVALID_PLUGIN_COMMAND',
      '命令名必须为 <pluginId>.<commandId>',
    );
  }
  return name;
};

/**
 * 将插件异常转换为 HTTP 错误
 * @param error 原始异常
 * @returns HTTP 错误
 */
export const toHttpError = (error: unknown): HttpError => {
  if (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { statusCode?: unknown }).statusCode === 'number' &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return new HttpError(
      (error as { statusCode: number }).statusCode,
      (error as { code: string }).code,
      error instanceof Error ? error.message : String(error),
    );
  }
  return new HttpError(
    500,
    'PLUGIN_INTERNAL_ERROR',
    error instanceof Error ? error.message : String(error),
  );
};

/**
 * 包装插件操作并映射错误
 * @param action 操作函数
 * @returns 操作结果
 */
export const runPluginAction = async <T>(
  action: () => Promise<T> | T,
): Promise<T> => {
  try {
    return await action();
  } catch (error) {
    throw toHttpError(error);
  }
};
