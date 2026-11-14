import type { ErrorRequestHandler } from 'express';
import { logError } from '../logger';
import { toPublicError } from '../core/errors';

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

  const publicError = toPublicError(error);
  logError(
    `${req.method} ${req.path} -> ${publicError.statusCode} ${publicError.code}: ${publicError.message}`,
  );

  if (res.headersSent) {
    return;
  }
  res.status(publicError.statusCode).json({
    error: { code: publicError.code, message: publicError.message },
  });
};
