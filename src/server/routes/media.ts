import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler';
import { MediaError } from '../core/media';
import {
  readMediaCookies,
  readMediaHeaders,
  readMediaKind,
  readMediaQueryInt,
  readMediaStatus,
  readMediaTaskId,
} from '../core/media/routeInput';
import type { MediaCreateInput, MediaService } from '../core/media';
import {
  readBodyObject,
  readOptionalString,
  readRequiredString,
} from './validation';

/** 媒体路由依赖 */
export interface MediaRouterDeps {
  /** 媒体服务 */
  service: MediaService;
}

/**
 * 构建创建请求
 * @param body 请求体
 * @returns 创建请求
 */
const buildCreateInput = (body: Record<string, unknown>): MediaCreateInput => {
  const kind = readMediaKind(body.kind);
  const dir = readOptionalString(body.dir, 'dir');
  const filename = readOptionalString(body.filename, 'filename');
  const referrer = readOptionalString(body.referrer, 'referrer');
  const userAgent = readOptionalString(body.userAgent, 'userAgent');
  const sourcePage = readOptionalString(body.sourcePage, 'sourcePage');
  const headers = readMediaHeaders(body.headers);
  const cookies = readMediaCookies(body.cookies);
  return {
    url: readRequiredString(body.url, 'url'),
    ...(kind ? { kind } : {}),
    ...(dir ? { dir } : {}),
    ...(filename ? { filename } : {}),
    ...(referrer ? { referrer } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(sourcePage ? { sourcePage } : {}),
    ...(headers ? { headers } : {}),
    ...(cookies ? { cookies } : {}),
  };
};

/**
 * 创建媒体路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createMediaRouter = (deps: MediaRouterDeps): Router => {
  const router = Router();

  router.get(
    '/media',
    asyncHandler(async (req, res) => {
      const query = req.query as Record<string, unknown>;
      const tasks = deps.service.list({
        status: readMediaStatus(query.status),
        offset: readMediaQueryInt(query.offset, 0, 0, Number.MAX_SAFE_INTEGER),
        limit: readMediaQueryInt(query.limit, 100, 1, 1000),
      });
      res.status(200).json({ tasks, total: tasks.length });
    }),
  );

  router.post(
    '/media',
    asyncHandler(async (req, res) => {
      const input = buildCreateInput(readBodyObject(req.body));
      const task = await deps.service.create(input);
      res.status(202).json({ task });
    }),
  );

  router.get(
    '/media/ffmpeg',
    asyncHandler(async (_req, res) => {
      res.status(200).json({ ffmpeg: deps.service.ffmpegStatus() });
    }),
  );

  router.post(
    '/media/clean',
    asyncHandler(async (_req, res) => {
      res.status(200).json({ removed: deps.service.clearFinished() });
    }),
  );

  router.get(
    '/media/:id',
    asyncHandler(async (req, res) => {
      const task = deps.service.get(readMediaTaskId(req.params.id));
      if (!task) {
        throw new MediaError(404, 'MEDIA_TASK_NOT_FOUND', '媒体任务不存在');
      }
      res.status(200).json({ task });
    }),
  );

  router.post(
    '/media/:id/pause',
    asyncHandler(async (req, res) => {
      res
        .status(200)
        .json({ task: await deps.service.pause(readMediaTaskId(req.params.id)) });
    }),
  );

  router.post(
    '/media/:id/resume',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        task: await deps.service.resume(readMediaTaskId(req.params.id)),
      });
    }),
  );

  router.post(
    '/media/:id/cancel',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        task: await deps.service.cancel(readMediaTaskId(req.params.id)),
      });
    }),
  );

  router.post(
    '/media/:id/retry',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        task: await deps.service.retry(readMediaTaskId(req.params.id)),
      });
    }),
  );

  return router;
};
