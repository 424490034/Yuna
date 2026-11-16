import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AddressInfo } from 'node:net';
import type { AuditLog } from '../../auth/audit';
import type { Role } from '../../auth/roles';
import { setRequestPrincipal } from '../../middleware/auth';
import { HttpError } from '../../core/errors';
import { logWarn } from '../../logger';
import { isTrustedNasListener } from './listener';
import {
  normalizeNasIdentity,
  runAsNasGatewayUser,
  toNasPrincipal,
} from './identity';
import type {
  NasGateway,
  NasIdentity,
  NasPlatform,
  NasRequestContext,
} from './types';

/** NAS 身份在响应中的键 */
const NAS_IDENTITY_KEY = 'nasIdentity';

/** NAS 鉴权选项 */
export interface NasAuthMiddlewareOptions {
  /** 平台 */
  platform: NasPlatform;
  /** 身份网关 */
  gateway: NasGateway;
  /** 受信套接字路径 */
  socketPath: string;
  /** 租户 */
  tenantId: string;
  /** 管理员角色 */
  adminRole: Role;
  /** 非管理员角色 */
  userRole: Role;
  /** 允许的浏览器来源 */
  trustedOrigins: string[];
  /** 审计日志 */
  audit?: AuditLog | null;
  /** 受信监听判定，用于测试注入 */
  isTrustedListener?: (context: NasRequestContext) => boolean;
}

/**
 * 构造网关请求上下文
 * @param req Express 请求
 * @returns 请求上下文
 */
const toRequestContext = (req: Request): NasRequestContext => {
  const socket = req.socket as typeof req.socket & {
    server?: { address(): AddressInfo | string | null };
  };
  const address = socket.server?.address() ?? null;
  return {
    method: req.method,
    headers: req.headers,
    remoteAddress: req.socket.remoteAddress,
    serverAddress: typeof address === 'string' ? address : '',
  };
};

/**
 * 校验写操作的浏览器来源
 * @param req 请求
 * @param trustedOrigins 允许来源
 */
const assertMutationOrigin = (
  req: Request,
  trustedOrigins: string[],
): void => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return;
  }
  const origin = req.header('origin');
  if (!origin) {
    return;
  }
  if (trustedOrigins.includes(origin)) {
    return;
  }
  let host = '';
  try {
    host = new URL(origin).host;
  } catch {
    host = '';
  }
  if (host && host === req.header('host')) {
    return;
  }
  throw new HttpError(403, 'NAS_ORIGIN_REJECTED', 'NAS 请求来源不受信');
};

/**
 * 记录 NAS 鉴权拒绝
 * @param audit 审计日志
 * @param req 请求
 * @param target 目标
 * @param detail 详情
 */
const auditRejection = (
  audit: AuditLog | null | undefined,
  req: Request,
  target: string,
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
      target,
      detail: { method: req.method, path: req.path, ...detail },
    })
    .catch(() => undefined);
};

/**
 * 创建 NAS 身份鉴权中间件
 * @param options 选项
 * @returns Express 中间件
 */
export const createNasAuthMiddleware = (
  options: NasAuthMiddlewareOptions,
): RequestHandler => {
  const trustedListener =
    options.isTrustedListener ??
    ((context: NasRequestContext) =>
      isTrustedNasListener(context, options.socketPath));

  return (req: Request, res: Response, next: NextFunction): void => {
    const context = toRequestContext(req);
    if (!trustedListener(context)) {
      auditRejection(options.audit, req, 'nas:listener', {
        platform: options.platform,
      });
      res.status(403).json({
        error: { code: 'UNTRUSTED_NAS_LISTENER', message: 'NAS 监听来源不受信' },
      });
      return;
    }
    try {
      assertMutationOrigin(req, options.trustedOrigins);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`NAS 请求来源拒绝：${message}`);
      auditRejection(options.audit, req, 'nas:origin', {
        platform: options.platform,
      });
      res.status(403).json({
        error: { code: 'NAS_ORIGIN_REJECTED', message: 'NAS 请求来源不受信' },
      });
      return;
    }
    void options.gateway
      .authenticate(context)
      .then((value) => {
        const identity = normalizeNasIdentity(value);
        if (!identity || identity.platform !== options.platform) {
          auditRejection(options.audit, req, 'nas:identity', {
            platform: options.platform,
          });
          res.status(401).json({
            error: {
              code: 'NAS_IDENTITY_REJECTED',
              message: 'NAS 账号校验失败',
            },
          });
          return;
        }
        const principal = toNasPrincipal(identity, {
          tenantId: options.tenantId,
          adminRole: options.adminRole,
          userRole: options.userRole,
        });
        setRequestPrincipal(res, principal, 'nas');
        res.locals[NAS_IDENTITY_KEY] = identity;
        runAsNasGatewayUser(identity, next);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        logWarn(`NAS 身份校验异常：${message}`);
        auditRejection(options.audit, req, 'nas:identity', {
          platform: options.platform,
          error: 'unavailable',
        });
        res.status(401).json({
          error: { code: 'NAS_IDENTITY_REJECTED', message: 'NAS 账号校验失败' },
        });
      });
  };
};

/**
 * 读取当前请求的 NAS 身份
 * @param res 响应对象
 * @returns NAS 身份或 null
 */
export const readNasIdentity = (res: Response): NasIdentity | null => {
  const value = res.locals[NAS_IDENTITY_KEY];
  if (!value || typeof value !== 'object') {
    return null;
  }
  return normalizeNasIdentity(value);
};
