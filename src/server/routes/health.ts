import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler';
import { isShuttingDown } from '../lifecycle';
import type { RouteDeps } from './deps';

/**
 * 创建健康检查路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createHealthRouter = (deps: RouteDeps): Router => {
  const router = Router();

  router.get(
    '/health',
    asyncHandler(async (_req, res) => {
      const engine = await deps.core.engineInfo();
      const uptimeSeconds = Math.max(
        0,
        Math.floor((Date.now() - deps.startedAt) / 1000),
      );
      const ready = engine.reachable && !isShuttingDown();
      res.status(200).json({
        status: engine.reachable ? 'ok' : 'degraded',
        app: 'yuna-headless-server',
        uptimeSeconds,
        live: true,
        ready,
        engine: {
          reachable: engine.reachable,
          version: engine.version || undefined,
          error: engine.error || undefined,
        },
      });
    }),
  );

  router.get('/health/live', (_req, res) => {
    const uptimeSeconds = Math.max(
      0,
      Math.floor((Date.now() - deps.startedAt) / 1000),
    );
    res.status(200).json({
      status: 'ok',
      app: 'yuna-headless-server',
      uptimeSeconds,
      live: true,
    });
  });

  router.get(
    '/health/ready',
    asyncHandler(async (_req, res) => {
      const shuttingDown = isShuttingDown();
      let reachable = false;
      try {
        reachable = (await deps.core.engineInfo()).reachable;
      } catch {
        reachable = false;
      }
      const ready = reachable && !shuttingDown;
      res.status(ready ? 200 : 503).json({
        status: ready ? 'ready' : 'not_ready',
        live: true,
        ready,
        shuttingDown,
        engine: { reachable },
      });
    }),
  );

  return router;
};
