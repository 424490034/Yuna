import path from 'node:path';
import { existsSync } from 'node:fs';
import express, { type Express } from 'express';
import { createAuthMiddleware } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger, securityHeaders } from './middleware/security';
import { createConfigRouter } from './routes/config';
import type { RouteDeps } from './routes/deps';
import { createHealthRouter } from './routes/health';
import { createHistoryRouter } from './routes/history';
import { createSettingsRouter } from './routes/settings';
import { createStatsRouter } from './routes/stats';
import { createTasksRouter } from './routes/tasks';
import type { DownloadCore, ServerConfig } from './core/types';

/** 创建应用选项 */
export interface CreateAppOptions {
  /** 服务配置 */
  config: ServerConfig;
  /** 下载核心 */
  core: DownloadCore;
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
    startedAt: options.startedAt ?? Date.now(),
  };
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use(securityHeaders);
  app.use(requestLogger);
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', createHealthRouter(deps));

  const auth = createAuthMiddleware({
    token: options.config.authToken,
    bindLoopback: options.config.bindLoopback,
  });
  app.use(
    '/api',
    auth,
    createConfigRouter(deps),
    createStatsRouter(deps),
    createSettingsRouter(deps),
    createHistoryRouter(deps),
    createTasksRouter(deps),
  );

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
