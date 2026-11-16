import type { ErrorRequestHandler } from 'express';
import { logError } from '../logger';
import { isHttpError } from '../core/errors';
import { redactSensitiveText } from './security';

/**
 * 判断是否为 JSON 解析错误
 * @param error 原始异常
 * @returns 是否为解析错误
 */
const isBodyParseError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const type = (error as { type?: unknown }).type;
  return type === 'entity.parse.failed';
};

/** 统一错误处理中间件 */
export const errorHandler: ErrorRequestHandler = (
  error,
  req,
  res,
  _next,
): void => {
  if (isBodyParseError(error)) {
    res.status(400).json({
      error: { code: 'INVALID_JSON', message: '请求体不是合法 JSON' },
    });
    return;
  }

  const publicError = isHttpError(error)
    ? {
        statusCode: error.statusCode,
        code: error.code,
        message: redactSensitiveText(error.message),
      }
    : {
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: '服务器内部错误',
      };
  const internalMessage =
    error instanceof Error ? error.message : String(error);
  logError(
    redactSensitiveText(
      `${req.method} ${req.path} -> ${publicError.statusCode} ${publicError.code}: ${internalMessage}`,
    ),
  );

  if (res.headersSent) {
    return;
  }
  res.status(publicError.statusCode).json({
    error: { code: publicError.code, message: publicError.message },
  });
};
