import { Router } from 'express';
import { HttpError } from '../core/errors';
import type { ServerSettings } from '../core/settings';
import type { TrackerService } from '../core/tracker';
import { asyncHandler } from '../middleware/asyncHandler';
import { readBodyObject, readStringArray } from './validation';

/** Tracker 路由依赖 */
export interface TrackerRouteDeps {
  /** Tracker 服务 */
  service: TrackerService;
}

/**
 * 创建 Tracker 状态路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createTrackersRouter = (deps: TrackerRouteDeps): Router => {
  const router = Router();

  router.get(
    '/trackers',
    asyncHandler(async (_req, res) => {
      res.status(200).json(await deps.service.getStatus());
    }),
  );

  router.put(
    '/trackers/blacklist',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      if (!Object.prototype.hasOwnProperty.call(body, 'blacklist')) {
        throw new HttpError(400, 'INVALID_BODY', 'blacklist 必须为数组');
      }
      const blacklist = readStringArray(body.blacklist, 'blacklist');
      res.status(200).json(await deps.service.setBlacklist(blacklist));
    }),
  );

  router.put(
    '/trackers/settings',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const patch: Partial<ServerSettings> = {};
      let touched = false;
      if (Object.prototype.hasOwnProperty.call(body, 'sourceUrl')) {
        patch.sourceUrl = body.sourceUrl as string;
        touched = true;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'probeEnabled')) {
        patch.probeEnabled = body.probeEnabled as boolean;
        touched = true;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'autoSyncHours')) {
        patch.autoSyncHours = body.autoSyncHours as number;
        touched = true;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'minSuccessRate')) {
        patch.minSuccessRate = body.minSuccessRate as number;
        touched = true;
      }
      if (!touched) {
        throw new HttpError(
          400,
          'INVALID_BODY',
          '至少提供 sourceUrl/probeEnabled/autoSyncHours/minSuccessRate 之一',
        );
      }
      res.status(200).json(await deps.service.updateOptions(patch));
    }),
  );

  router.post(
    '/trackers/probe',
    asyncHandler(async (_req, res) => {
      res.status(200).json(await deps.service.probeAll());
    }),
  );

  return router;
};
