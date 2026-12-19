import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuditLog } from '../auth/audit';
import { readSessionCookie } from '../auth/session/cookies';
import { readRequestToken } from './auth';

/** 安全方法集合 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** CSRF 校验选项 */
export interface CsrfMiddlewareOptions {
  /** 是否启用 */
  enabled: boolean;
  /** 会话 Cookie 名称 */
  sessionCookieName: string;
  /** 审计日志 */
  audit?: AuditLog | null;
}

/**
 * 判断 Sec-Fetch-Site 是否可接受
 * @param value 请求头值
 * @returns 是否可接受
 */
const isAcceptedFetchSite = (value: string): boolean => {
  const normalized = value.trim().toLowerCase();
  return normalized === 'same-origin' || normalized === 'none';
};

/**
 * 判断 Origin 是否与请求同域
 * @param origin 原始 Origin
 * @param req 请求
 * @returns 是否同口径
 */
const isSameOrigin = (origin: string, req: Request): boolean => {
  if (!origin || origin === 'null') {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const host = (req.get('host') ?? '').trim().toLowerCase();
  if (!host || parsed.host.toLowerCase() !== host) {
    return false;
  }
  return parsed.protocol.toLowerCase() === `${req.protocol}:`.toLowerCase();
};

/**
 * 记录 CSRF 拒绝审计
 * @param audit 审计日志
 * @param req 请求
 * @param detail 详情
 */
const auditCsrfRejection = (
  audit: AuditLog | null | undefined,
  req: Request,
  detail: Record<string, unknown>,
): void => {
  if (!audit) {
    return;
  }
  void audit
    .append({
      action: 'permission.denied',
      outcome: 'failure',
      principal: null,
      ip: req.ip ?? '',
      userAgent: req.header('user-agent') ?? '',
      target: 'csrf',
      detail: {
        method: req.method,
        path: req.path,
        ...detail,
      },
    })
    .catch(() => undefined);
};

/**
 * 创建 Cookie 会话 CSRF 防护中间件
 * 仅校验携带会话 Cookie 且未使用 Bearer/设备令牌的写请求
 * @param options 选项
 * @returns Express 中间件
 */
export const createCsrfMiddleware = (
  options: CsrfMiddlewareOptions,
): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!options.enabled || SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }
    if (readRequestToken(req)) {
      next();
      return;
    }
    const sessionToken = readSessionCookie(req, options.sessionCookieName);
    if (!sessionToken) {
      next();
      return;
    }

    const fetchSite = req.header('sec-fetch-site');
    if (fetchSite !== undefined && fetchSite !== '') {
      if (isAcceptedFetchSite(fetchSite)) {
        next();
        return;
      }
      auditCsrfRejection(options.audit, req, {
        reason: 'sec-fetch-site',
        secFetchSite: fetchSite,
      });
      res.status(403).json({
        error: { code: 'CSRF_REJECTED', message: '跨站请求被拒绝' },
      });
      return;
    }

    const origin = req.header('origin');
    if (origin === undefined || origin === '') {
      next();
      return;
    }
    if (isSameOrigin(origin, req)) {
      next();
      return;
    }
    auditCsrfRejection(options.audit, req, {
      reason: 'origin',
      origin,
    });
    res.status(403).json({
      error: { code: 'CSRF_REJECTED', message: '跨站请求被拒绝' },
    });
  };
};
