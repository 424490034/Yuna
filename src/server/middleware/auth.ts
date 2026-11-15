import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** 鉴权策略 */
export interface AuthPolicy {
  /** 访问令牌，空字符串表示免密 */
  token: string;
  /** 是否绑定回环地址 */
  bindLoopback: boolean;
  /** 额外令牌校验（设备令牌） */
  verifyToken?: (token: string) => boolean;
}

/**
 * 从请求头读取令牌
 * @param req 请求
 * @returns 令牌或空字符串
 */
export const readRequestToken = (req: Request): string => {
  const header = req.header('x-yuna-token');
  if (header?.trim()) {
    return header.trim();
  }
  const authorization = req.header('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  return match ? match[1].trim() : '';
};

/** 计算固定长度摘要 */
const digest = (value: string): Buffer =>
  createHash('sha256').update(value, 'utf8').digest();

/**
 * 常量时间比较令牌
 * @param expected 期望令牌
 * @param actual 实际令牌
 * @returns 是否匹配
 */
export const tokensMatch = (expected: string, actual: string): boolean => {
  if (!expected || !actual) {
    return false;
  }
  return timingSafeEqual(digest(expected), digest(actual));
};

/**
 * 创建鉴权中间件
 * @param policy 鉴权策略
 * @returns Express 中间件
 */
export const createAuthMiddleware = (policy: AuthPolicy): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!policy.token && policy.bindLoopback) {
      res.locals.authKind = 'loopback';
      next();
      return;
    }
    if (!policy.token && !policy.verifyToken) {
      res.status(503).json({
        error: {
          code: 'AUTH_NOT_CONFIGURED',
          message: '非本机绑定必须配置访问令牌',
        },
      });
      return;
    }

    const token = readRequestToken(req);
    if (
      (policy.token && tokensMatch(policy.token, token)) ||
      (policy.verifyToken?.(token) ?? false)
    ) {
      res.locals.authKind = 'token';
      next();
      return;
    }

    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: '访问令牌缺失或不正确',
      },
    });
  };
};
