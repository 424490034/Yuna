import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuditLog } from '../auth/audit';
import {
  createDevicePrincipal,
  createOperatorPrincipal,
  type Principal,
} from '../auth/principal';
import { hasAnyRole, type Role } from '../auth/roles';
import { readSessionCookie } from '../auth/session/cookies';
import type { SessionStore } from '../auth/session/sessionStore';

/** 鉴权策略 */
export interface AuthPolicy {
  /** 操作员令牌；空字符串表示未配置 */
  token: string;
  /** 是否仅绑定回环地址 */
  bindLoopback: boolean;
  /** 设备令牌校验（兼容旧接口） */
  verifyToken?: (token: string) => boolean;
  /** 设备令牌身份解析 */
  resolveDevice?: (token: string) => Principal | null;
  /** 会话存储 */
  sessions?: SessionStore | null;
  /** 是否启用会话认证，未启用时不影响旧模式回退 */
  sessionsEnabled?: boolean;
  /** 会话 Cookie 名称 */
  sessionCookieName?: string;
  /** 审计日志 */
  audit?: AuditLog | null;
  /** 默认租户 */
  tenantId?: string;
}

/** 响应身份键 */
const PRINCIPAL_KEY = 'principal';

/**
 * 从请求头读取访问令牌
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

/** 固定长度摘要 */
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
 * 读取当前请求身份
 * @param res 响应对象
 * @returns 身份或 null
 */
export const readPrincipal = (res: Response): Principal | null => {
  const value = res.locals[PRINCIPAL_KEY];
  if (!value || typeof value !== 'object') {
    return null;
  }
  return value as Principal;
};

/**
 * 写入当前请求身份
 * @param res 响应对象
 * @param principal 身份
 * @param authKind 认证方式
 */
export const setRequestPrincipal = (
  res: Response,
  principal: Principal,
  authKind: string,
): void => {
  res.locals.authKind = authKind;
  res.locals[PRINCIPAL_KEY] = principal;
};

/**
 * 记录权限拒绝审计
 * @param audit 审计日志
 * @param req 请求
 * @param principal 身份
 * @param target 目标
 */
export const auditPermissionDenied = (
  audit: AuditLog | null | undefined,
  req: Request,
  principal: Principal | null,
  target: string,
): void => {
  if (!audit) {
    return;
  }
  void audit.append({
    action: 'permission.denied',
    outcome: 'failure',
    principal: principal
      ? {
          id: principal.id,
          kind: principal.kind,
          username: principal.username,
          tenantId: principal.tenantId,
        }
      : null,
    ip: req.ip ?? '',
    userAgent: req.header('user-agent') ?? '',
    target,
    detail: { method: req.method, path: req.path },
  });
};

/**
 * 创建角色校验中间件
 * @param required 允许的角色
 * @param options 选项
 * @returns Express 中间件
 */
export const requireRoles = (
  required: Role[],
  options: { audit?: AuditLog | null; target?: string } = {},
): RequestHandler => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const principal = readPrincipal(res);
    if (!principal) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: '认证信息缺失或错误' },
      });
      return;
    }
    if (!hasAnyRole(principal.roles, required)) {
      auditPermissionDenied(
        options.audit,
        req,
        principal,
        options.target ?? req.path,
      );
      res.status(403).json({
        error: { code: 'PERMISSION_DENIED', message: '权限不足' },
      });
      return;
    }
    next();
  };
};

/**
 * 创建鉴权中间件
 * @param policy 鉴权策略
 * @returns Express 中间件
 */
export const createAuthMiddleware = (policy: AuthPolicy): RequestHandler => {
  const tenantId = policy.tenantId ?? 'default';
  const cookieName = policy.sessionCookieName ?? 'yuna_session';
  const sessionsAvailable =
    Boolean(policy.sessions) && policy.sessionsEnabled !== false;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (!policy.token && !policy.verifyToken && !sessionsAvailable) {
      if (policy.bindLoopback) {
        res.locals.authKind = 'loopback';
        res.locals[PRINCIPAL_KEY] = createOperatorPrincipal('loopback', tenantId);
        next();
        return;
      }
      res.status(503).json({
        error: {
          code: 'AUTH_NOT_CONFIGURED',
          message: '非保护绑定必须配置访问令牌',
        },
      });
      return;
    }

    const token = readRequestToken(req);
    if (policy.token && tokensMatch(policy.token, token)) {
      res.locals.authKind = 'token';
      res.locals[PRINCIPAL_KEY] = createOperatorPrincipal(
        'operator-token',
        tenantId,
      );
      next();
      return;
    }

    if (token) {
      const devicePrincipal = policy.resolveDevice?.(token);
      if (devicePrincipal) {
        res.locals.authKind = 'device';
        res.locals[PRINCIPAL_KEY] = devicePrincipal;
        next();
        return;
      }
      if (policy.verifyToken?.(token)) {
        res.locals.authKind = 'token';
        res.locals[PRINCIPAL_KEY] = createDevicePrincipal({
          id: 'device:paired',
          name: 'paired-device',
          tenantId,
        });
        next();
        return;
      }
    }

    if (policy.sessions && sessionsAvailable) {
      const sessionToken = readSessionCookie(req, cookieName);
      const principal = sessionToken
        ? policy.sessions.resolve(sessionToken)
        : null;
      if (principal) {
        res.locals.authKind = 'session';
        res.locals[PRINCIPAL_KEY] = principal;
        next();
        return;
      }
    }

    if (!policy.token && policy.bindLoopback && !token) {
      res.locals.authKind = 'loopback';
      res.locals[PRINCIPAL_KEY] = createOperatorPrincipal('loopback', tenantId);
      next();
      return;
    }

    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: '认证信息缺失或错误',
      },
    });
  };
};
