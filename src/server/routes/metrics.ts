import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler';
import {
  collectMetricsSnapshot,
  type MetricsCollectOptions,
} from '../diagnostics/metrics';
import type { RouteDeps } from './deps';

/** 指标路由选项 */
export type MetricsRouterOptions = MetricsCollectOptions;

/**
 * 创建指标路由
 * @param deps 路由依赖
 * @param options 指标选项
 * @returns 路由实例
 */
export const createMetricsRouter = (
  deps: RouteDeps,
  options: MetricsRouterOptions = {},
): Router => {
  const router = Router();

  router.get(
    '/metrics',
    asyncHandler(async (_req, res) => {
      const metrics = await collectMetricsSnapshot(deps, options);
      res.status(200).json({ metrics });
    }),
  );

  return router;
};
