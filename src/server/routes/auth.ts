import { Router, type NextFunction, type Request, type Response } from 'express';
import { HttpError } from '../core/errors';
import { PairingError } from '../auth/pairing';
import { asyncHandler } from '../middleware/asyncHandler';
import { readRequestToken, tokensMatch } from '../middleware/auth';
import type { RouteDeps } from './deps';
import { readBodyObject, readOptionalString, readRequiredString } from './validation';

/** 将配对错误转换为 HTTP 错误 */
const toHttpError = (error: unknown): never => {
  if (error instanceof PairingError) {
    throw new HttpError(error.status, 'PAIRING_ERROR', error.message);
  }
  throw error;
};

/** 读取认证运行时 */
const requireAuth = (deps: RouteDeps) => {
  if (!deps.auth) {
    throw new HttpError(503, 'AUTH_UNAVAILABLE', '认证服务未启用');
  }
  return deps.auth;
};

/**
 * 创建公开认证路由
 * 仅包含健康状态、设备码申请与轮询
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createPublicAuthRouter = (deps: RouteDeps): Router => {
  const router = Router();

  router.get('/auth/status', (_req, res) => {
    res.status(200).json({
      auth: {
        required: Boolean(deps.config.authToken) || !deps.config.bindLoopback,
        tlsEnabled: Boolean(deps.config.tlsCertFile && deps.config.tlsKeyFile),
        pairingEnabled: Boolean(deps.auth),
      },
    });
  });

  router.post(
    '/auth/pair/request',
    asyncHandler(async (req, res) => {
      const auth = requireAuth(deps);
      const body = readBodyObject(req.body);
      try {
        const request = auth.pairing.request({
          clientName: readOptionalString(body.clientName, 'clientName') ?? 'device',
          deviceId: readOptionalString(body.deviceId, 'deviceId'),
        });
        res.status(201).json({
          requestId: request.requestId,
          userCode: request.userCode,
          expiresAt: request.expiresAt,
          interval: 2,
        });
      } catch (error) {
        return toHttpError(error);
      }
    }),
  );

  router.post(
    '/auth/pair/poll',
    asyncHandler(async (req, res) => {
      const auth = requireAuth(deps);
      const body = readBodyObject(req.body);
      try {
        const result = auth.pairing.poll(readRequiredString(body.requestId, 'requestId'));
        res.status(200).json(result);
      } catch (error) {
        return toHttpError(error);
      }
    }),
  );

  return router;
};

/**
 * 创建设备管理路由
 * 需在鉴权中间件之后挂载
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createAuthRouter = (deps: RouteDeps): Router => {
  const router = Router();

  /** 设备管理只允许操作员令牌 */
  const requireOperator = (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!deps.config.authToken) {
      res.status(503).json({
        error: {
          code: 'OPERATOR_TOKEN_NOT_CONFIGURED',
          message: '设备管理需要先配置操作员令牌',
        },
      });
      return;
    }
    if (!tokensMatch(deps.config.authToken, readRequestToken(req))) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: '需要操作员令牌' },
      });
      return;
    }
    next();
  };

  router.use('/auth', requireOperator);

  router.get('/auth/pair/pending', (_req, res) => {
    const auth = requireAuth(deps);
    res.status(200).json({ requests: auth.pairing.listPending() });
  });

  router.post(
    '/auth/pair/approve',
    asyncHandler(async (req, res) => {
      const auth = requireAuth(deps);
      const body = readBodyObject(req.body);
      const requestId = readRequiredString(body.requestId, 'requestId');
      const approve = body.approve !== false;
      try {
        const result = approve
          ? auth.pairing.approve(requestId)
          : auth.pairing.deny(requestId);
        res.status(200).json({
          requestId: result.requestId,
          status: result.status,
          expiresAt: result.expiresAt,
        });
      } catch (error) {
        return toHttpError(error);
      }
    }),
  );

  router.get('/auth/devices', (_req, res) => {
    const auth = requireAuth(deps);
    res.status(200).json({
      devices: auth.deviceTokens.list().map((item) => ({
        id: item.id,
        name: item.name,
        createdAt: item.createdAt,
        lastUsedAt: item.lastUsedAt,
        expiresAt: item.expiresAt,
      })),
    });
  });

  router.delete('/auth/devices/:id', (req, res) => {
    const auth = requireAuth(deps);
    const removed = auth.deviceTokens.revoke(req.params.id);
    if (!removed) {
      throw new HttpError(404, 'DEVICE_NOT_FOUND', '设备不存在');
    }
    res.status(200).json({ id: req.params.id, revoked: true });
  });

  return router;
};
