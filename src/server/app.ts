import path from 'node:path';
import { existsSync } from 'node:fs';
import express, { type Express, type RequestHandler } from 'express';
import { createAuthMiddleware, requireRoles } from './middleware/auth';
import {
  createNasAuthMiddleware,
  readNasIdentity,
} from './platform/nas/middleware';
import { createNasDirectoryGuard } from './platform/nas/directory-guard';
import { createNasRouter } from './platform/nas/routes';
import { NasTaskAccess } from './platform/nas/task-access';
import type {
  NasPlatformRuntime,
  NasServerConfig,
} from './platform/nas/types';
import { errorHandler } from './middleware/errorHandler';
import {
  assertPublicBindingSafe,
  DEFAULT_SECURITY_CONFIG,
  requestLogger,
  securityHeaders,
  type SecurityConfig,
} from './middleware/security';
import { createCsrfMiddleware } from './middleware/csrf';
import { createSecurityRuntime } from './middleware/rateLimit';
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
import { createDiagnosticsRouter } from './routes/diagnostics';
import { createMetricsRouter } from './routes/metrics';
import { createSettingsRouter } from './routes/settings';
import { createStatsRouter } from './routes/stats';
import { createTrackersRouter } from './routes/trackers';
import { createTasksRouter } from './routes/tasks';
import { createTaskStorageRouter } from './routes/taskStorage';
import { createTaskVerificationRouter } from './routes/taskVerification';
import { createTorrentUploadRouter } from './routes/torrentUpload';
import { createHistoryStore } from './history/historyStore';
import type { HistoryQueryService } from './history/types';
import type { DownloadCore, ServerConfig } from './core/types';
import type { StorageService } from './core/btStorage/types';
import type { NatService } from './core/nat';
import type { GeoIpService } from './core/geoip';
import type { SpeedLimitService } from './core/speedLimit';
import type { MediaService } from './core/media';
import type { HeadlessPluginManager } from './core/plugins';
import {
  createTrackerService,
  type TrackerService,
} from './core/tracker';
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
  /** Tracker 服务，未提供时自动创建 */
  trackers?: TrackerService;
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
  /** BT 存储操作服务 */
  storage?: StorageService;
  /** NAS 平台运行时，仅 NAS 认证模式使用 */
  nas?: NasPlatformRuntime | null;
  /** 公开部署安全配置，未提供时按服务配置或默认值 */
  security?: SecurityConfig;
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
 * 解析 NAS 配置，未提供时按默认 operator 模式
 * @param config 服务配置
 * @returns NAS 配置
 */
const resolveNasConfig = (config: ServerConfig): NasServerConfig => {
  const extended = config as ServerConfig & { nas?: NasServerConfig };
  return (
    extended.nas ?? {
      mode: 'operator',
      platform: null,
      socketPath: '',
      roots: [],
      configFile: '',
      adminRole: 'admin',
      userRole: 'downloader',
      trustedOrigins: [],
      timeoutMs: 5000,
      gatewaySocket: '',
      socketGroup: '',
    }
  );
};

/**
 * 解析公开部署安全配置
 * @param options 应用选项
 * @returns 安全配置
 */
const resolveSecurityConfig = (options: CreateAppOptions): SecurityConfig => {
  const extended = options.config as ServerConfig & {
    security?: SecurityConfig;
  };
  return (
    options.security ??
    extended.security ??
    DEFAULT_SECURITY_CONFIG
  );
};

/**
 * 创建 Express 应用
 * @param options 应用选项
 * @returns Express 实例
 */
export const createApp = (options: CreateAppOptions): Express => {
  const trackers =
    options.trackers ??
    createTrackerService({
      getSettings: () => options.core.getSettings(),
      updateSettings: (input, updateOptions) =>
        options.core.updateSettings(input, updateOptions),
      stateFile: path.join(options.config.dataDir, 'tracker-state.json'),
    });
  const deps: RouteDeps = {
    config: options.config,
    core: options.core,
    trackers,
    auth: options.auth,
    startedAt: options.startedAt ?? Date.now(),
  };
  const nasConfig = resolveNasConfig(options.config);
  const nasRuntime = options.nas ?? null;
  if (nasConfig.mode !== 'operator' && !nasRuntime) {
    throw new Error('NAS 认证模式缺少平台运行时');
  }
  const securityConfig = resolveSecurityConfig(options);
  assertPublicBindingSafe({
    host: options.config.host,
    tlsEnabled: Boolean(
      options.config.tlsCertFile && options.config.tlsKeyFile,
    ),
    trustProxy: options.config.trustProxy,
    nasMode: nasConfig.mode !== 'operator',
    allowInsecure: securityConfig.publicBinding.allowInsecure,
  });
  const history =
    options.history ??
    createHistoryStore(options.config.historyFile, options.config.maxHistory);
  const services =
    options.headlessAuth ??
    createHeadlessAuthRuntime(resolveAuthConfig(options.config));
  deps.ownership = services.ownership;
  const security = createSecurityRuntime({
    config: securityConfig,
    audit: services.audit,
  });
  const auth = nasRuntime
    ? createNasAuthMiddleware({
        platform: nasRuntime.platform,
        gateway: nasRuntime.gateway,
        socketPath: nasConfig.socketPath,
        tenantId: services.config.tenantId,
        adminRole: nasConfig.adminRole,
        userRole: nasConfig.userRole,
        trustedOrigins: nasConfig.trustedOrigins,
        audit: services.audit,
        ...(nasRuntime.isTrustedListener
          ? { isTrustedListener: nasRuntime.isTrustedListener }
          : {}),
      })
    : createAuthMiddleware({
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
          services.oidc ||
            services.ldap ||
            services.sessions.listAll().length > 0,
        ),
        sessionCookieName: services.config.cookie.name,
        audit: services.audit,
        tenantId: services.config.tenantId,
      });
  const csrf = createCsrfMiddleware({
    enabled: securityConfig.csrf.enabled,
    sessionCookieName: services.config.cookie.name,
    audit: services.audit,
  });
  /** NAS 原始种子上传目录守卫，认证后执行 */
  const nasTorrentGuard = nasRuntime
    ? createNasDirectoryGuard({
        files: nasRuntime.files,
        defaultDir: options.config.downloadDir,
        audit: services.audit,
        paths: ['/'],
        resolveDirectory: (req, fallback) => {
          const value = req.query.dir;
          return typeof value === 'string' && value.trim()
            ? value.trim()
            : fallback;
        },
      })
    : undefined;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', options.config.trustProxy);
  app.use(securityHeaders);
  app.use(requestLogger);
  app.use(createMdxpRouter(deps, security));
  app.use(
    '/api/tasks/torrent',
    createTorrentUploadRouter({
      config: options.config,
      core: options.core,
      hooks: options.plugins,
      services,
      auth,
      csrf,
      ...(nasTorrentGuard ? { preHandle: nasTorrentGuard } : {}),
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  if (options.bridge) {
    app.use('/bridge', createBridgePublicRouter(options.bridge));
  }

  app.use('/api', csrf);
  app.use('/api', createHealthRouter(deps));
  app.use('/api', createPublicAuthRouter(deps, services, security));

  /** NAS 任务输出访问校验，operator 模式为空 */
  const nasTaskAccess = nasRuntime
    ? new NasTaskAccess(nasRuntime.files, services.ownership)
    : null;
  const protectedRouters = [
    createAuthRouter(deps, services, security),
    createUsersRouter(services),
    createAuditRouter(services.audit),
    createConfigRouter(deps),
    createStatsRouter(deps),
    createMetricsRouter(deps, { history, media: options.media }),
    createDiagnosticsRouter(deps, { history, media: options.media }),
    createSettingsRouter(deps),
    createTrackersRouter({ service: trackers }),
    createHistoryRouter(deps, history, services),
    createNotificationsRouter(deps, history, services),
    createTasksRouter(deps, services, {
      hooks: options.plugins,
      ...(nasTaskAccess
        ? { nas: { taskAccess: nasTaskAccess, readNasIdentity } }
        : {}),
    }),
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
  if (nasRuntime && nasTaskAccess) {
    protectedRouters.push(
      createNasRouter({ runtime: nasRuntime, taskAccess: nasTaskAccess, deps }),
    );
  }
  if (options.storage) {
    protectedRouters.push(
      createTaskStorageRouter(deps, services, {
        storage: options.storage,
        ...(nasTaskAccess
          ? { nas: { taskAccess: nasTaskAccess, readNasIdentity } }
          : {}),
      }),
      createTaskVerificationRouter(deps, services, {
        storage: options.storage,
      }),
    );
  }
  app.use('/api', auth);

  /** 管理面路由守卫，仅 operator/admin 放行 */
  const privilegedGuard = (target: string): RequestHandler =>
    requireRoles(['operator', 'admin'], {
      audit: services.audit,
      target,
    });
  app.use('/api/settings', privilegedGuard('settings'));
  app.use('/api/trackers', privilegedGuard('settings'));
  app.use('/api/diagnostics', privilegedGuard('diagnostics'));
  app.use('/api/metrics', privilegedGuard('metrics'));
  app.use('/api/nat', privilegedGuard('nat'));
  app.use('/api/geoip', privilegedGuard('geoip'));
  app.use('/api/speed-limit', privilegedGuard('speedLimit'));
  app.use(
    '/api/media',
    requireRoles(['operator', 'admin', 'downloader'], {
      audit: services.audit,
      target: 'media',
    }),
  );
  app.use('/api/plugins', privilegedGuard('plugins'));
  if (options.bridge) {
    app.use('/api/bridge', privilegedGuard('bridge'));
  }

  if (nasRuntime) {
    app.use(
      '/api',
      createNasDirectoryGuard({
        files: nasRuntime.files,
        defaultDir: options.config.downloadDir,
        audit: services.audit,
      }),
    );
  }

  app.use('/api', ...protectedRouters);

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
