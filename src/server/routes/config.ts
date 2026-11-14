import { Router } from 'express';
import { toPublicConfig } from '../config';
import type { RouteDeps } from './deps';

/**
 * 创建配置读取路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createConfigRouter = (deps: RouteDeps): Router => {
  const router = Router();

  router.get('/config', (_req, res) => {
    res.status(200).json(toPublicConfig(deps.config));
  });

  return router;
};
