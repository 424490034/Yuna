import { Router } from 'express';
import { listAllowedDirectory } from '../core/directoryBrowser';
import { HttpError } from '../core/errors';
import {
  normalizeNotificationSettingsPatch,
  type ServerSettings,
} from '../core/settings';
import {
  buildTuningRecommendations,
  normalizeTuningPatch,
  probeDiskSpace,
  type TuningStatsSnapshot,
} from '../core/tuning';
import { asyncHandler } from '../middleware/asyncHandler';
import type { RouteDeps } from './deps';
import {
  readBodyObject,
  readRequiredString,
  readStringArray,
} from './validation';

/**
 * 读取布尔查询参数
 * @param value 原始值
 * @returns 是否启用
 */
const readFlag = (value: unknown): boolean => {
  if (value === undefined || value === null || value === '') {
    return false;
  }
  const normalized = String(value).trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(normalized);
};

/**
 * 构造不回传代理密码的设置响应
 * @param settings 设置
 * @returns 脱敏设置
 */
const toSettingsResponse = (
  settings: ServerSettings,
): Record<string, unknown> => {
  const { proxyPassword, ...safe } = settings;
  return {
    ...safe,
    proxyPasswordConfigured: Boolean(proxyPassword),
  };
};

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
      res.status(200).json({ settings: toSettingsResponse(settings) });
    }),
  );

  router.get(
    '/settings/tuning',
    asyncHandler(async (_req, res) => {
      const settings = await deps.core.getSettings();
      res.status(200).json({ tuning: settings.tuning });
    }),
  );

  router.get(
    '/settings/tuning/recommendation',
    asyncHandler(async (_req, res) => {
      const settings = await deps.core.getSettings();
      let stats: TuningStatsSnapshot | null = null;
      try {
        const global = await deps.core.getStats();
        stats = {
          downloadSpeed: global.downloadSpeed,
          uploadSpeed: global.uploadSpeed,
          numActive: global.numActive,
          numWaiting: global.numWaiting,
          numStopped: global.numStopped,
          numStoppedTotal: global.numStoppedTotal,
        };
      } catch {
        stats = null;
      }
      const disk = await probeDiskSpace(deps.config.downloadDir);
      const recommendations = buildTuningRecommendations({
        tuning: settings.tuning,
        stats,
        disk,
      });
      res.status(200).json({
        tuning: settings.tuning,
        stats,
        disk,
        recommendations,
        generatedAt: Date.now(),
      });
    }),
  );

  router.put(
    '/settings/tuning',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const patchSource = Object.prototype.hasOwnProperty.call(body, 'tuning')
        ? body.tuning
        : body;
      const patch = normalizeTuningPatch(patchSource);
      const settings = await deps.core.updateSettings({
        tuning: patch,
      } as unknown as Partial<ServerSettings>);
      res.status(200).json({ settings: toSettingsResponse(settings), tuning: settings.tuning });
    }),
  );

  router.get(
    '/settings/directories',
    asyncHandler(async (req, res) => {
      const query = req.query as Record<string, unknown>;
      const requested =
        typeof query.path === 'string' ? query.path : undefined;
      const result = await listAllowedDirectory({
        allowedDirs: deps.config.allowedDirs,
        defaultDir: deps.config.downloadDir,
        requested,
        includeHidden: readFlag(query.hidden),
        includeFiles: readFlag(query.files),
      });
      res.status(200).json(result);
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
      if (Object.prototype.hasOwnProperty.call(body, 'proxyUsername')) {
        if (typeof body.proxyUsername !== 'string') {
          throw new HttpError(
            400,
            'INVALID_BODY',
            'proxyUsername 必须为字符串',
          );
        }
        input.proxyUsername = body.proxyUsername;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'proxyPassword')) {
        if (typeof body.proxyPassword !== 'string') {
          throw new HttpError(
            400,
            'INVALID_BODY',
            'proxyPassword 必须为字符串',
          );
        }
        input.proxyPassword = body.proxyPassword;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'noProxy')) {
        if (typeof body.noProxy !== 'string') {
          throw new HttpError(400, 'INVALID_BODY', 'noProxy 必须为字符串');
        }
        input.noProxy = body.noProxy;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'trackers')) {
        input.trackers = readStringArray(body.trackers, 'trackers');
      }
      if (Object.prototype.hasOwnProperty.call(body, 'notifications')) {
        normalizeNotificationSettingsPatch(body.notifications);
      }
      if (Object.prototype.hasOwnProperty.call(body, 'tuning')) {
        normalizeTuningPatch(body.tuning);
      }
      const settings = await deps.core.updateSettings(input);
      res.status(200).json({ settings: toSettingsResponse(settings) });
    }),
  );

  router.post(
    '/trackers/sync',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const url = readRequiredString(body.url ?? body.sourceUrl, 'url');
      const settings = await deps.core.syncTrackers(url);
      res.status(200).json({ settings: toSettingsResponse(settings) });
    }),
  );

  return router;
};
