import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler';
import { toPublicConfig } from '../config';
import { readLogTail } from '../logger';
import { isShuttingDown } from '../lifecycle';
import {
  collectMetricsSnapshot,
  type MetricsCollectOptions,
} from '../diagnostics/metrics';
import type { RouteDeps } from './deps';

/** 诊断包选项 */
export type DiagnosticsRouterOptions = MetricsCollectOptions;

/** 诊断包日志尾部行数上限 */
const LOG_TAIL_MAX_LINES = 200;

/** 诊断包日志尾部字节上限 */
const LOG_TAIL_MAX_BYTES = 64 * 1024;

/** 缓存的包版本 */
let cachedVersion: string | null = null;

/**
 * 读取服务版本，失败时回退环境变量
 * @returns 版本号
 */
const readVersion = (): string => {
  if (cachedVersion) {
    return cachedVersion;
  }
  try {
    const file = path.resolve(__dirname, '../../../package.json');
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      version?: unknown;
    };
    cachedVersion =
      typeof parsed.version === 'string' && parsed.version
        ? parsed.version
        : 'unknown';
  } catch {
    cachedVersion =
      process.env.npm_package_version ||
      process.env.YUNA_SERVER_VERSION ||
      'unknown';
  }
  return cachedVersion;
};

/**
 * 创建诊断包路由
 * @param deps 路由依赖
 * @param options 诊断选项
 * @returns 路由实例
 */
export const createDiagnosticsRouter = (
  deps: RouteDeps,
  options: DiagnosticsRouterOptions = {},
): Router => {
  const router = Router();

  router.get(
    '/diagnostics',
    asyncHandler(async (_req, res) => {
      const metrics = await collectMetricsSnapshot(deps, options);
      const shuttingDown = isShuttingDown();
      const logFile = (deps.config.logFile || '').trim();
      const payload = {
        app: 'yuna-headless-server',
        version: readVersion(),
        generatedAt: Date.now(),
        uptimeSeconds: metrics.uptimeSeconds,
        health: {
          status: metrics.engine.reachable ? 'ok' : 'degraded',
          live: true,
          ready: metrics.engine.reachable && !shuttingDown,
          shuttingDown,
          engine: metrics.engine,
        },
        config: toPublicConfig(deps.config),
        metrics,
        logs: {
          file: logFile || null,
          maxLines: LOG_TAIL_MAX_LINES,
          tail: logFile
            ? readLogTail(logFile, {
                maxLines: LOG_TAIL_MAX_LINES,
                maxBytes: LOG_TAIL_MAX_BYTES,
              })
            : [],
        },
      };
      const stamp = new Date(payload.generatedAt)
        .toISOString()
        .replace(/[:.]/g, '-');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="yuna-diagnostics-${stamp}.json"`,
      );
      res.status(200).json(payload);
    }),
  );

  return router;
};
