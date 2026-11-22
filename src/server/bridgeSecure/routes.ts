// 远程扩展桥的公开路由与操作员路由

import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../core/errors';
import { asyncHandler } from '../middleware/asyncHandler';
import type { BridgeRuntime } from './runtime';

/** 为桥路由统一添加禁用缓存头 */
const noStore = (_req: Request, res: Response, next: NextFunction): void => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  next();
};

/**
 * 创建公开桥路由
 * 仅暴露发现信息与 nonce 签发，不包含密钥或配对码
 * @param runtime 桥运行时
 * @returns 路由实例
 */
export const createBridgePublicRouter = (runtime: BridgeRuntime): Router => {
  const router = Router();
  router.use(noStore);

  router.get('/discovery', (_req, res) => {
    res.status(200).json({
      runtime: 'server',
      bridge: {
        protocol: 'yuna-bridge.v1',
        version: 1,
        pairing: true,
        reconnect: true,
        attestation: runtime.attestationDiscovery(),
      },
    });
  });

  router.post('/nonce', (req, res) => {
    if (req.header('x-yuna-bridge') !== '1') {
      res.status(400).json({
        error: { code: 'INVALID_BRIDGE_HEADER', message: '缺少桥接请求头' },
      });
      return;
    }
    const issued = runtime.issueNonce();
    if (!issued.ok) {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'nonce 数量已达上限' },
      });
      return;
    }
    res.status(200).json({
      nonce: issued.nonce,
      ttlSeconds: issued.ttlSeconds,
    });
  });

  return router;
};

/**
 * 创建操作员桥路由
 * 需在 Bearer 鉴权中间件之后挂载
 * @param runtime 桥运行时
 * @returns 路由实例
 */
export const createBridgeOperatorRouter = (runtime: BridgeRuntime): Router => {
  const router = Router();
  router.use(noStore);

  router.get('/bridge/status', (_req, res) => {
    res.status(200).json(runtime.status());
  });

  router.post('/bridge/pairing/code', (_req, res) => {
    const created = runtime.createPairingCode();
    if (!created.ok) {
      res.status(429).json({
        error: { code: 'PAIRING_BUSY', message: '待使用配对码已达上限' },
      });
      return;
    }
    res.status(201).json({
      code: created.code,
      formattedCode: created.formattedCode,
      expiresAt: created.expiresAt,
      ttlSeconds: created.ttlSeconds,
    });
  });

  router.get('/bridge/credentials', (_req, res) => {
    res.status(200).json({ credentials: runtime.listCredentials() });
  });

  router.delete(
    '/bridge/credentials/:id',
    asyncHandler(async (req, res) => {
      const credentialId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;
      if (!credentialId) {
        throw new HttpError(400, 'INVALID_CREDENTIAL_ID', '凭证标识无效');
      }
      const revoked = await runtime.revokeCredential(credentialId);
      if (!revoked) {
        throw new HttpError(404, 'CREDENTIAL_NOT_FOUND', '凭证不存在');
      }
      res.status(200).json({ id: credentialId, revoked: true });
    }),
  );

  return router;
};
