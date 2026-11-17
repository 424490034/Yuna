import { Router } from 'express';
import type { BridgeAuthenticator } from './bridgeAuth';
import { sendMdxpError } from './mdxpErrors';
import {
  createMdxpHandlers,
  type MdxpHandlerDeps,
} from './mdxpHandlers';
import {
  MDXP_API_VERSION,
  MDXP_ERRORS,
  MDXP_FEATURE_REPORT,
  MDXP_METHODS,
} from './mdxpProtocol';
import { attachMdxpEvents } from './mdxpSse';
import type { MdxpRequest } from './mdxpTypes';
import { MdxpError } from './mdxpTypes';
import type { BridgeHealthInfo } from './types';

/** 路由依赖 */
export interface MdxpRouterOptions extends MdxpHandlerDeps {
  /** 请求认证器 */
  authenticator: BridgeAuthenticator;
  /** 读取桥接健康状态 */
  getHealth: () => BridgeHealthInfo;
}

/** 判断普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 校验 JSON-RPC 请求 */
const readRequest = (body: unknown): MdxpRequest => {
  if (!isRecord(body)) {
    throw new MdxpError(
      MDXP_ERRORS.invalidRequest,
      '请求必须为单个 JSON-RPC 对象',
      400,
    );
  }
  if (body.jsonrpc !== '2.0') {
    throw new MdxpError(
      MDXP_ERRORS.invalidRequest,
      'jsonrpc 必须为 2.0',
      400,
    );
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
    throw new MdxpError(
      MDXP_ERRORS.invalidRequest,
      'id 必须为字符串或数字',
      400,
    );
  }
  return {
    jsonrpc: '2.0',
    id: id as string | number | null | undefined,
    method: body.method.trim(),
    params: body.params,
  };
};

/**
 * 构造发现信息
 * @param health 桥接健康状态
 * @returns 脱敏后的发现信息
 */
const buildDiscovery = (health: BridgeHealthInfo): Record<string, unknown> => ({
  apiVersion: MDXP_API_VERSION,
  protocol: 'jsonrpc-2.0',
  transport: { rpc: '/mdxp', events: '/mdxp/events' },
  instance: {
    app: 'yuna-download-bridge',
    runtime: process.platform,
    protocolVersion: health.protocolVersion,
    running: health.running,
  },
  auth: { type: 'bearer', fromQuery: false },
  methods: Object.values(MDXP_METHODS),
  capabilities: { ...MDXP_FEATURE_REPORT },
});

/**
 * 创建桌面桥 MDXP 路由
 * @param options 路由依赖
 * @returns 路由实例
 */
export const createMdxpRouter = (options: MdxpRouterOptions): Router => {
  const router = Router();
  const handlers = createMdxpHandlers(options);

  router.get('/discovery', (_req, res) => {
    res.status(200).json(buildDiscovery(options.getHealth()));
  });

  router.post('/mdxp', async (req, res) => {
    let id: string | number | null | undefined;
    try {
      const client = options.authenticator(req);
      const request = readRequest(req.body);
      id = request.id;
      const handler = handlers[request.method];
      if (!handler) {
        throw new MdxpError(
          MDXP_ERRORS.methodNotFound,
          `未知方法：${request.method}`,
          404,
        );
      }
      const result = await handler(request.params, client);
      res.status(200).json({ jsonrpc: '2.0', id: request.id ?? null, result });
    } catch (error) {
      sendMdxpError(res, id, error);
    }
  });

  router.get('/mdxp/events', async (req, res) => {
    try {
      options.authenticator(req);
    } catch (error) {
      sendMdxpError(res, null, error);
      return;
    }
    try {
      await attachMdxpEvents({ deps: options, req, res });
    } catch (error) {
      if (!res.headersSent) {
        sendMdxpError(res, null, error);
      }
    }
  });

  return router;
};
