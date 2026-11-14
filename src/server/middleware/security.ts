import type { NextFunction, Request, Response } from 'express';
import { logInfo } from '../logger';

/** Web UI 内容安全策略 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

/**
 * 设置安全响应头
 * @param req 请求
 * @param res 响应
 * @param next 下一中间件
 */
export const securityHeaders = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  if (req.originalUrl.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
};

/**
 * 记录请求方法与路径，不记录查询参数与请求体
 * @param req 请求
 * @param res 响应
 * @param next 下一中间件
 */
export const requestLogger = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const startedAt = Date.now();
  const route = req.originalUrl.split('?')[0];
  res.on('finish', () => {
    const duration = Date.now() - startedAt;
    logInfo(`${req.method} ${route} ${res.statusCode} ${duration}ms`);
  });
  next();
};
