import { Router } from 'express';
import type { SpeedLimitService } from '../core/speedLimit';
import { readSpeedLimitPatch, readTurtle } from '../core/speedLimit';
import { asyncHandler } from '../middleware/asyncHandler';
import { readBodyObject } from './validation';

/** 限速路由依赖 */
export interface SpeedLimitRouterDeps {
  /** Headless 限速服务 */
  service: SpeedLimitService;
}

/**
 * 创建限速状态与应用路由
 * 路由只做参数校验，档位语义与 aria2 下发由注入服务完成
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createSpeedLimitRouter = (deps: SpeedLimitRouterDeps): Router => {
  const router = Router();

  router.get(
    '/speed-limit',
    asyncHandler(async (_req, res) => {
      res.status(200).json({ state: deps.service.getState() });
    }),
  );

  router.put(
    '/speed-limit',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const patch = readSpeedLimitPatch(body);
      const state = await deps.service.setProfile(patch);
      res.status(200).json({ state });
    }),
  );

  router.post(
    '/speed-limit/turtle',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const turtle = readTurtle(body.turtle);
      const state = await deps.service.setTurtle(turtle);
      res.status(200).json({ state });
    }),
  );

  router.post(
    '/speed-limit/apply',
    asyncHandler(async (_req, res) => {
      const state = await deps.service.apply();
      res.status(200).json({ state });
    }),
  );

  router.post(
    '/speed-limit/recompute',
    asyncHandler(async (_req, res) => {
      await deps.service.recompute();
      res.status(200).json({ state: deps.service.getState() });
    }),
  );

  return router;
};
