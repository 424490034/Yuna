import { Router } from 'express';
import { HttpError } from '../core/errors';
import type { ServerSettings } from '../core/settings';
import { asyncHandler } from '../middleware/asyncHandler';
import type { RouteDeps } from './deps';
import {
  readBodyObject,
  readRequiredString,
  readStringArray,
} from './validation';

/**
 * 创建设置与 Tracker 同步路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createSettingsRouter = (deps: RouteDeps): Router => {
  const router = Router();

  router.get(
    '/settings',
    asyncHandler(async (_req, res) => {
      const settings = await deps.core.getSettings();
      res.status(200).json({ settings });
    }),
  );

  router.put(
    '/settings',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const input = body as unknown as Partial<ServerSettings>;
      if (Object.prototype.hasOwnProperty.call(body, 'proxyUrl')) {
        if (typeof body.proxyUrl !== 'string') {
          throw new HttpError(400, 'INVALID_BODY', 'proxyUrl 必须为字符串');
        }
        input.proxyUrl = body.proxyUrl;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'trackers')) {
        input.trackers = readStringArray(body.trackers, 'trackers');
      }
      const settings = await deps.core.updateSettings(input);
      res.status(200).json({ settings });
    }),
  );

  router.post(
    '/trackers/sync',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const url = readRequiredString(body.url, 'url');
      const settings = await deps.core.syncTrackers(url);
      res.status(200).json({ settings });
    }),
  );

  return router;
};
