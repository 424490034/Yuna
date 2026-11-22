import express, { Router } from 'express';
import type { RequestHandler } from 'express';
import { PairingError } from '../auth/pairing';
import { HttpError } from '../core/errors';
import { createAuthMiddleware, readPrincipal } from '../middleware/auth';
import { asyncHandler } from '../middleware/asyncHandler';
import { redactSensitiveText } from '../middleware/security';
import {
  createRateLimitMiddleware,
  recordRateLimitFailure,
  recordRateLimitSuccess,
  type RateLimitScope,
  type SecurityRuntime,
} from '../middleware/rateLimit';
import type { RouteDeps } from '../routes/deps';
import { readBodyObject, readOptionalString, readRequiredString } from '../routes/validation';
import { MDXP_ERRORS } from './constants';
import { createMdxpHandlers } from './handlers';
import { attachMdxpEvents } from './sse';
import { MdxpError, type MdxpRequest } from './types';

/** 判断普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 校验 JSON-RPC 请求 */
const readRequest = (body: unknown): MdxpRequest => {
  if (!isRecord(body) || Array.isArray(body)) {
    throw new MdxpError(MDXP_ERRORS.invalidRequest, '请求必须为单个 JSON-RPC 对象', 400);
  }
  if (body.jsonrpc !== '2.0') {
    throw new MdxpError(MDXP_ERRORS.invalidRequest, 'jsonrpc 必须为 2.0', 400);
  }
  if (typeof body.method !== 'string' || !body.method.trim()) {
    throw new MdxpError(MDXP_ERRORS.invalidRequest, 'method 不能为空', 400);
  }
  const id = body.id;
  if (
    id !== undefined &&
    id !== null &&
    typeof id !== 'string' &&
    typeof id !== 'number'
  ) {
    throw new MdxpError(MDXP_ERRORS.invalidRequest, 'id 必须为字符串或数字', 400);
  }
  return {
    jsonrpc: '2.0',
    id: id as string | number | null | undefined,
    method: body.method.trim(),
    params: body.params,
  };
};

/** 创建 JSON-RPC 错误响应 */
const errorResponse = (
  id: string | number | null | undefined,
  error: MdxpError,
): Record<string, unknown> => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: {
    code: error.code,
    message: error.message,
    ...(error.data ? { data: error.data } : {}),
  },
});

/**
 * 创建 MDXP 路由
 * 独立于 /api，使用 4MiB 请求上限与设备令牌鉴权
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createMdxpRouter = (
  deps: RouteDeps,
  security?: SecurityRuntime,
): Router => {
  const router = Router();
  const handlers = createMdxpHandlers({
    core: deps.core,
    config: deps.config,
    ...(deps.ownership ? { ownership: deps.ownership } : {}),
  });
  const auth = createAuthMiddleware({
    token: deps.config.authToken,
    bindLoopback: deps.config.bindLoopback,
    verifyToken: deps.auth?.deviceTokens.verify,
  });

  /**
   * 生成作用域限流中间件
   * @param scope 作用域
   * @returns 中间件列表
   */
  const rateLimiters = (scope: RateLimitScope): RequestHandler[] => {
    if (!security || !security.config.rateLimit.enabled) {
      return [];
    }
    return [
      createRateLimitMiddleware({
        limiter: security[scope],
        scope,
        audit: security.audit,
      }),
    ];
  };

  /** 统一配对错误 */
  const readPairingError = (error: unknown): never => {
    if (error instanceof PairingError) {
      throw new HttpError(error.status, 'PAIRING_ERROR', error.message);
    }
    throw error;
  };

  router.post(
    '/mdxp/pair/request',
    ...rateLimiters('pairing'),
    express.json({ limit: '4kb' }),
    asyncHandler(async (req, res) => {
      if (!deps.auth) {
        throw new HttpError(503, 'PAIRING_UNAVAILABLE', '设备配对未启用');
      }
      const body = readBodyObject(req.body);
      try {
        const request = deps.auth.pairing.request({
          clientName: readOptionalString(body.clientName, 'clientName') ?? 'device',
          deviceId: readOptionalString(body.deviceId, 'deviceId'),
        });
        recordRateLimitSuccess(res);
        res.status(201).json({
          requestId: request.requestId,
          userCode: request.userCode,
          expiresAt: request.expiresAt,
          interval: 2,
        });
      } catch (error) {
        recordRateLimitFailure(res);
        return readPairingError(error);
      }
    }),
  );

  router.post(
    '/mdxp/pair/poll',
    ...rateLimiters('pairing'),
    express.json({ limit: '4kb' }),
    asyncHandler(async (req, res) => {
      if (!deps.auth) {
        throw new HttpError(503, 'PAIRING_UNAVAILABLE', '设备配对未启用');
      }
      const body = readBodyObject(req.body);
      try {
        const result = deps.auth.pairing.poll(
          readRequiredString(body.requestId, 'requestId'),
        );
        recordRateLimitSuccess(res);
        res.status(200).json(result);
      } catch (error) {
        recordRateLimitFailure(res);
        return readPairingError(error);
      }
    }),
  );

  router.post(
    '/mdxp',
    ...rateLimiters('mdxp'),
    express.json({ limit: '4mb' }),
    auth,
    asyncHandler(async (req, res) => {
      let request: MdxpRequest | undefined;
      try {
        request = readRequest(req.body);
        const handler = handlers[request.method];
        if (!handler) {
          throw new MdxpError(
            MDXP_ERRORS.methodNotFound,
            `未知方法：${request.method}`,
            404,
          );
        }
        const result = await handler(request.params ?? {}, {
          principal: readPrincipal(res),
        });
        recordRateLimitSuccess(res);
        res.status(200).json({ jsonrpc: '2.0', id: request.id ?? null, result });
      } catch (error) {
        recordRateLimitFailure(res);
        const mdxpError =
          error instanceof MdxpError
            ? error
            : new MdxpError(
                MDXP_ERRORS.invalidParams,
                error instanceof Error
                  ? redactSensitiveText(error.message)
                  : '参数校验失败',
                400,
                { retryable: false },
              );
        res.status(mdxpError.httpStatus).json(errorResponse(request?.id, mdxpError));
      }
    }),
  );

  router.get(
    '/mdxp/events',
    ...rateLimiters('mdxp'),
    auth,
    asyncHandler(async (req, res) => {
      await attachMdxpEvents({ deps, req, res });
    }),
  );

  return router;
};
