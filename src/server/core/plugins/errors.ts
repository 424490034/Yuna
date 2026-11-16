import type { PluginErrorCode } from './types';

/** 插件业务错误 */
export class PluginError extends Error {
  /** 业务错误码 */
  readonly code: PluginErrorCode;
  /** 建议 HTTP 状态码 */
  readonly statusCode: number;
  /** 附加信息 */
  readonly details?: unknown;

  /**
   * 创建插件错误
   * @param code 错误码
   * @param statusCode HTTP 状态码
   * @param message 错误信息
   * @param details 附加信息
   */
  constructor(
    code: PluginErrorCode,
    statusCode: number,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'PluginError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * 判断是否为插件错误
 * @param error 原始异常
 * @returns 是否为插件错误
 */
export const isPluginError = (error: unknown): error is PluginError =>
  error instanceof PluginError;

/**
 * 将异常归一化为插件错误
 * @param error 原始异常
 * @param fallbackCode 兜底错误码
 * @param fallbackStatus 兜底状态码
 * @returns 插件错误
 */
export const toPluginError = (
  error: unknown,
  fallbackCode: PluginErrorCode = 'PLUGIN_EXECUTION_FAILED',
  fallbackStatus = 500,
): PluginError => {
  if (isPluginError(error)) {
    return error;
  }
  const message =
    error instanceof Error && error.message
      ? error.message
      : typeof error === 'string' && error
        ? error
        : '插件执行失败';
  return new PluginError(fallbackCode, fallbackStatus, message.slice(0, 2000));
};

/**
 * 将异常转成可读消息
 * @param error 原始异常
 * @returns 错误消息
 */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
