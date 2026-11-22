import express, { type NextFunction, type Request, type Response } from 'express';
import { BRIDGE_BODY_LIMIT } from './constants';
import type { BridgeAuthenticator } from './bridgeAuth';
import type { BridgeSubmissionService } from './bridgeSubmission';
import type { BridgeTaskController } from './bridgeTasks';
import { BridgeError } from './errors';
import {
  applyCors,
  asRecord,
  assertNoQueryToken,
  createGuardMiddleware,
  readBrowser,
  readString,
  sendBridgeError,
} from './httpHelpers';
import { sendMdxpError } from './mdxpErrors';
import { MDXP_ERRORS } from './mdxpProtocol';
import { createMdxpRouter } from './mdxpRouter';
import { MdxpError } from './mdxpTypes';
import type { MdxpEngineStatus } from './mdxpTypes';
import type { PairingService } from './pairingService';
import {
  assertExtensionOrigin,
  isValidExtensionId,
  isValidInstallationId,
  sanitizeUserAgent,
} from './security';
import type {
  BridgeHealthInfo,
  HealthCheckResult,
  PairPhase,
  PairPollResult,
} from './types';

/** HTTP 应用配置 */
export interface BridgeHttpOptions {
  /** 配对服务 */
  pairing: PairingService;
  /** 请求认证器 */
  authenticator: BridgeAuthenticator;
  /** 提交服务 */
  submission: BridgeSubmissionService;
  /** Local task controller */
  tasks?: BridgeTaskController;
  /** 获取监听端口 */
  getPort: () => number | null;
  /** 获取桥接状态 */
  getHealth: () => BridgeHealthInfo;
  /** 获取配对阶段 */
  getPairingPhase: () => PairPhase | 'idle';
  /** 获取引擎状态 */
  getEngineStatus?: () => Promise<MdxpEngineStatus> | MdxpEngineStatus;
}

/**
 * 创建桥接 HTTP 应用
 * @param options 配置
 * @returns Express 实例
 */
export const createBridgeHttpApp = (options: BridgeHttpOptions): express.Express => {
  const {
    pairing,
    authenticator,
    submission,
    tasks,
    getPort,
    getHealth,
    getPairingPhase,
    getEngineStatus,
  } = options;
  const app = express();
  app.disable('x-powered-by');
  app.use(createGuardMiddleware(getPort));
  app.use(express.json({ limit: BRIDGE_BODY_LIMIT }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') {
      res.status(applyCors(req, res, false) ? 204 : 403).end();
      return;
    }
    if (!applyCors(req, res, true)) {
      if (req.path === '/mdxp' || req.path === '/mdxp/events') {
        sendMdxpError(
          res,
          null,
          new MdxpError(
            MDXP_ERRORS.permissionDenied,
            '来源不被允许',
            403,
          ),
        );
        return;
      }
      res.status(403).json({
        error: { code: 'ORIGIN_REJECTED', message: '来源不被允许' },
      });
      return;
    }
    next();
  });

  const wrap =
    (handler: (req: Request, res: Response) => Promise<void> | void) =>
    (req: Request, res: Response): void => {
      // 同步抛出的业务错误也要走统一错误响应
      Promise.resolve()
        .then(() => handler(req, res))
        .catch((error: unknown) => sendBridgeError(res, error));
    };

  app.get(
    '/health',
    wrap((req, res) => {
      assertNoQueryToken(req);
      let authenticated = false;
      let clientId: string | undefined;
      if (req.get('authorization')) {
        const client = authenticator(req);
        authenticated = true;
        clientId = client.id;
      }
      const result: HealthCheckResult = {
        ...getHealth(),
        app: 'yuna-download-bridge',
        pairing: getPairingPhase(),
        authenticated,
        clientId,
      };
      res.status(200).json(result);
    }),
  );

  app.post(
    '/health',
    wrap((req, res) => {
      assertNoQueryToken(req);
      let authenticated = false;
      let clientId: string | undefined;
      if (req.get('authorization')) {
        const client = authenticator(req);
        authenticated = true;
        clientId = client.id;
      }
      const result: HealthCheckResult = {
        ...getHealth(),
        app: 'yuna-download-bridge',
        pairing: getPairingPhase(),
        authenticated,
        clientId,
      };
      res.status(200).json(result);
    }),
  );

  app.post(
    '/pair/start',
    wrap((req, res) => {
      const body = asRecord(req.body);
      const browser = readBrowser(body.browser);
      const extensionId = readString(body, 'extensionId') ?? '';
      if (!isValidExtensionId(browser, extensionId)) {
        throw new BridgeError('extension-rejected', '扩展 ID 格式不合法', 403);
      }
      const installationId = readString(body, 'installationId') ?? '';
      if (!isValidInstallationId(installationId)) {
        throw new BridgeError('extension-rejected', '安装标识格式不合法', 403);
      }
      const origin = assertExtensionOrigin({
        origin: req.get('origin'),
        browser,
        extensionId,
      });
      const userAgent = sanitizeUserAgent(req.get('user-agent') ?? '');
      const result = pairing.submitPairRequest({
        code: readString(body, 'code') ?? '',
        browser,
        extensionId,
        installationId,
        origin,
        client: userAgent ? { userAgent } : undefined,
      });
      res.status(200).json(result);
    }),
  );

  app.post(
    '/pair/status',
    wrap(async (req, res) => {
      const body = asRecord(req.body);
      const pairId = readString(body, 'pairId') ?? '';
      const browser = readBrowser(body.browser);
      const extensionId = readString(body, 'extensionId') ?? '';
      const installationId = readString(body, 'installationId') ?? '';
      if (!pairId || !extensionId || !installationId) {
        throw new BridgeError('protocol', '配对轮询参数不完整', 400);
      }
      assertExtensionOrigin({
        origin: req.get('origin'),
        browser,
        extensionId,
      });
      const result: PairPollResult = await pairing.pollPair(pairId, {
        extensionId,
        installationId,
      });
      res.status(200).json(result);
    }),
  );

  app.post(
    '/download/submit',
    wrap(async (req, res) => {
      const client = authenticator(req);
      const result = await submission.submit(client, asRecord(req.body));
      res.status(200).json(result);
    }),
  );

  /**
   * Require the local task controller
   * @returns Task controller
   */
  const requireTasks = (): BridgeTaskController => {
    if (!tasks) {
      throw new BridgeError('bridge-unavailable', '本地任务接口尚未启用', 503);
    }
    return tasks;
  };

  app.post(
    '/tasks/list',
    wrap(async (req, res) => {
      authenticator(req);
      const body = asRecord(req.body);
      const result = await requireTasks().list(readString(body, 'status'));
      res.status(200).json(result);
    }),
  );

  app.post(
    '/tasks/pause',
    wrap(async (req, res) => {
      authenticator(req);
      const body = asRecord(req.body);
      await requireTasks().pause(readString(body, 'taskId') ?? '');
      res.status(200).json({ ok: true });
    }),
  );

  app.post(
    '/tasks/resume',
    wrap(async (req, res) => {
      authenticator(req);
      const body = asRecord(req.body);
      await requireTasks().resume(readString(body, 'taskId') ?? '');
      res.status(200).json({ ok: true });
    }),
  );

  app.post(
    '/tasks/remove',
    wrap(async (req, res) => {
      authenticator(req);
      const body = asRecord(req.body);
      await requireTasks().remove(readString(body, 'taskId') ?? '');
      res.status(200).json({ ok: true });
    }),
  );

  app.use(
    createMdxpRouter({
      authenticator,
      submission,
      tasks,
      getHealth,
      getEngineStatus,
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: '接口不存在' },
    });
  });

  app.use(
    (
      error: unknown,
      req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      if (req.path !== '/mdxp') {
        next(error);
        return;
      }
      const statusCode = (error as { status?: number }).status === 413 ? 413 : 400;
      const mdxpError = new MdxpError(
        statusCode === 413 ? MDXP_ERRORS.invalidRequest : MDXP_ERRORS.parse,
        statusCode === 413 ? '请求体过大' : '请求体不是合法 JSON',
        statusCode,
      );
      sendMdxpError(res, null, mdxpError);
    },
  );

  app.use(
    (
      error: unknown,
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      const statusCode = (error as { status?: number }).status === 413 ? 413 : 400;
      res.status(statusCode).json({
        error: {
          code: statusCode === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_BODY',
          message: statusCode === 413 ? '请求体过大' : '请求体不是合法 JSON',
        },
      });
    },
  );

  return app;
};
