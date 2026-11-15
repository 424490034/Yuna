import path from 'node:path';
import { existsSync } from 'node:fs';
import express, { type Express } from 'express';
import { createAuthMiddleware } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger, securityHeaders } from './middleware/security';
import { createAuthRouter, createPublicAuthRouter } from './routes/auth';
import { createConfigRouter } from './routes/config';
import type { AuthRuntime, RouteDeps } from './routes/deps';
import { createHealthRouter } from './routes/health';
import { createHistoryRouter } from './routes/history';
import { createMdxpRouter } from './mdxp';
import { createSettingsRouter } from './routes/settings';
import { createStatsRouter } from './routes/stats';
import { createTasksRouter } from './routes/tasks';
import type { DownloadCore, ServerConfig } from './core/types';
import {
  createBridgeOperatorRouter,
  createBridgePublicRouter,
} from './bridgeSecure';
import type { BridgeRuntime } from './bridgeSecure';

/** 创建应用选项 */
export interface CreateAppOptions {
  /** 服务配置 */
  config: ServerConfig;
  /** 下载核心 */
  core: DownloadCore;
  /** 认证运行时 */
  auth?: AuthRuntime;
  /** 远程扩展桥运行时 */
  bridge?: BridgeRuntime | null;
  /** 服务启动时间 */
  startedAt?: number;
}

/**
 * 创建 Express 应用
 * @param options 应用选项
 * @returns Express 实例
 */
export const createApp = (options: CreateAppOptions): Express => {
  const deps: RouteDeps = {
    config: options.config,
    core: options.core,
    auth: options.auth,
    startedAt: options.startedAt ?? Date.now(),
  };
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', options.config.trustProxy);
  app.use(securityHeaders);
  app.use(requestLogger);
  app.use(createMdxpRouter(deps));
  app.use(express.json({ limit: '100kb' }));

  if (options.bridge) {
    app.use('/bridge', createBridgePublicRouter(options.bridge));
  }

  app.use('/api', createHealthRouter(deps));
  app.use('/api', createPublicAuthRouter(deps));

  const auth = createAuthMiddleware({
    token: options.config.authToken,
    bindLoopback: options.config.bindLoopback,
    verifyToken: options.auth?.deviceTokens.verify,
  });
  const protectedRouters = [
    createAuthRouter(deps),
    createConfigRouter(deps),
    createStatsRouter(deps),
    createSettingsRouter(deps),
    createHistoryRouter(deps),
    createTasksRouter(deps),
  ];
  if (options.bridge) {
    protectedRouters.push(createBridgeOperatorRouter(options.bridge));
  }
  app.use('/api', auth, ...protectedRouters);

  const indexPath = path.join(options.config.webDir, 'index.html');
  if (existsSync(indexPath)) {
    app.use(
      express.static(options.config.webDir, {
        index: 'index.html',
        etag: true,
        maxAge: 0,
      }),
    );
  }

  app.get('/', (_req, res) => {
    if (existsSync(indexPath)) {
      res.sendFile(indexPath);
      return;
    }
    res.status(200).json({
      app: 'yuna-headless-server',
      message: 'Web UI 未安装，请访问 /api/health',
    });
  });

  app.use((_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: '接口不存在' },
    });
  });

  app.use(errorHandler);
  return app;
};
