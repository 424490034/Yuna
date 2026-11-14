import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler';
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
      res.status(200).json({
        status: engine.reachable ? 'ok' : 'degraded',
        app: 'yuna-headless-server',
        uptimeSeconds,
        engine: {
          reachable: engine.reachable,
          version: engine.version || undefined,
          error: engine.error || undefined,
        },
      });
    }),
  );

  return router;
};
