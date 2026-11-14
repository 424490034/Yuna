import { Router } from 'express';
import { normalizeTaskQuery, type TaskQueryInput } from '../core/taskQuery';
import { asyncHandler } from '../middleware/asyncHandler';
import type { RouteDeps } from './deps';

/**
 * 创建历史记录路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createHistoryRouter = (deps: RouteDeps): Router => {
  const router = Router();

  router.get(
    '/history',
    asyncHandler(async (req, res) => {
      const query = normalizeTaskQuery(
        req.query as TaskQueryInput,
        deps.config.maxTaskQuery,
      );
      const tasks = await deps.core.listHistory(query);
      res.status(200).json({ tasks });
    }),
  );

  return router;
};
