import path from 'node:path';
import { existsSync } from 'node:fs';
import express, { type Express } from 'express';
import { createAuthMiddleware } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger, securityHeaders } from './middleware/security';
import { createAuthRouter, createPublicAuthRouter } from './routes/auth';
import { createAuditRouter } from './routes/audit';
import { createConfigRouter } from './routes/config';
import { createUsersRouter } from './routes/users';
import type { AuthRuntime, RouteDeps } from './routes/deps';
import { loadAuthConfig, type AuthConfig } from './auth/config';
import {
  createHeadlessAuthRuntime,
  type HeadlessAuthRuntime,
} from './auth/runtime';
import { createDevicePrincipal } from './auth/principal';
import { createHealthRouter } from './routes/health';
import { createHistoryRouter } from './routes/history';
import { createNotificationsRouter } from './routes/notifications';
import { createNatRouter } from './routes/nat';
import { createGeoIpRouter } from './routes/geoip';
import { createSpeedLimitRouter } from './routes/speedLimit';
import { createMediaRouter } from './routes/media';
import { createPluginsRouter } from './routes/plugins';
import { createMdxpRouter } from './mdxp';
import { createSettingsRouter } from './routes/settings';
import { createStatsRouter } from './routes/stats';
import { createTasksRouter } from './routes/tasks';
import { createHistoryStore } from './history/historyStore';
import type { HistoryQueryService } from './history/types';
import type { DownloadCore, ServerConfig } from './core/types';
import type { NatService } from './core/nat';
import type { GeoIpService } from './core/geoip';
import type { SpeedLimitService } from './core/speedLimit';
import type { MediaService } from './core/media';
import type { HeadlessPluginManager } from './core/plugins';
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
  /** 历史查询服务，未提供时按配置创建 */
  history?: HistoryQueryService;
  /** NAT 诊断服务 */
  nat?: NatService;
  /** GeoIP 服务 */
  geoip?: GeoIpService;
  /** 限速服务 */
  speedLimit?: SpeedLimitService;
  /** Headless 认证运行时（测试注入） */
  headlessAuth?: HeadlessAuthRuntime;
  /** 媒体下载服务 */
  media?: MediaService;
  /** 插件服务 */
  plugins?: HeadlessPluginManager;
}

/**
 * 解析认证配置，缺少扩展配置时按默认值关闭外部身份
 * @param config 服务配置
 * @returns 认证配置
 */
const resolveAuthConfig = (config: ServerConfig): AuthConfig => {
  const extended = config as ServerConfig & { auth?: AuthConfig };
  return (
    extended.auth ??
    loadAuthConfig({}, process.cwd(), config.dataDir, false)
  );
};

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
  const history =
    options.history ??
    createHistoryStore(options.config.historyFile, options.config.maxHistory);
  const services =
    options.headlessAuth ??
    createHeadlessAuthRuntime(resolveAuthConfig(options.config));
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
  app.use('/api', createPublicAuthRouter(deps, services));

  const auth = createAuthMiddleware({
    token: options.config.authToken,
    bindLoopback: options.config.bindLoopback,
    verifyToken: options.auth?.deviceTokens.verify,
    resolveDevice: (token) => {
      if (!options.auth?.deviceTokens.verify(token)) {
        return null;
      }
      return createDevicePrincipal({
        id: 'device:paired',
        name: 'paired-device',
        tenantId: services.config.tenantId,
      });
    },
    sessions: services.sessions,
    sessionsEnabled: Boolean(
      services.oidc || services.ldap || services.sessions.listAll().length > 0,
    ),
    sessionCookieName: services.config.cookie.name,
    audit: services.audit,
    tenantId: services.config.tenantId,
  });
  const protectedRouters = [
    createAuthRouter(deps, services),
    createUsersRouter(services),
    createAuditRouter(services.audit),
    createConfigRouter(deps),
    createStatsRouter(deps),
    createSettingsRouter(deps),
    createHistoryRouter(deps, history, services),
    createNotificationsRouter(deps, history, services),
    createTasksRouter(deps, services, options.plugins),
  ];
  if (options.nat) {
    protectedRouters.push(createNatRouter({ service: options.nat }));
  }
  if (options.geoip) {
    protectedRouters.push(createGeoIpRouter({ service: options.geoip }));
  }
  if (options.speedLimit) {
    protectedRouters.push(
      createSpeedLimitRouter({ service: options.speedLimit }),
    );
  }
  if (options.media) {
    protectedRouters.push(createMediaRouter({ service: options.media }));
  }
  if (options.plugins) {
    protectedRouters.push(createPluginsRouter({ plugins: options.plugins }));
  }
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
