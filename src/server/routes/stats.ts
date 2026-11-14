import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler';
import type { RouteDeps } from './deps';

/**
 * 创建统计路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createStatsRouter = (deps: RouteDeps): Router => {
  const router = Router();

  router.get(
    '/stats',
    asyncHandler(async (_req, res) => {
      const stats = await deps.core.getStats();
      res.status(200).json({ stats });
    }),
  );

  return router;
};
