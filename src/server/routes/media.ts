import { Router, type Response } from 'express';
import { readPrincipal } from '../middleware/auth';
import { asyncHandler } from '../middleware/asyncHandler';
import type { Principal } from '../auth/principal';
import { MediaError } from '../core/media';
import { describeHeadlessFfmpegVerification } from '../core/media/ffmpegVerification';
import {
  readMediaCookies,
  readMediaHeaders,
  readMediaKind,
  readMediaMergeFilename,
  readMediaMergeSegments,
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
 * 读取当前请求身份
 * @param res 响应对象
 * @returns 身份或 null
 */
const currentPrincipal = (res: Response): Principal | null =>
  readPrincipal(res);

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
      const tasks = deps.service.list(
        {
          status: readMediaStatus(query.status),
          offset: readMediaQueryInt(query.offset, 0, 0, Number.MAX_SAFE_INTEGER),
          limit: readMediaQueryInt(query.limit, 100, 1, 1000),
        },
        currentPrincipal(res) ?? undefined,
      );
      res.status(200).json({ tasks, total: tasks.length });
    }),
  );

  router.post(
    '/media',
    asyncHandler(async (req, res) => {
      const input = buildCreateInput(readBodyObject(req.body));
      const task = await deps.service.create(
        input,
        currentPrincipal(res) ?? undefined,
      );
      res.status(202).json({ task });
    }),
  );

  router.get(
    '/media/ffmpeg',
    asyncHandler(async (_req, res) => {
      const status = deps.service.ffmpegStatus();
      const verification = await describeHeadlessFfmpegVerification(
        status.path || null,
      );
      res.status(200).json({ ffmpeg: { ...status, verification } });
    }),
  );

  router.post(
    '/media/clean',
    asyncHandler(async (_req, res) => {
      res.status(200).json({
        removed: deps.service.clearFinished(
          currentPrincipal(res) ?? undefined,
        ),
      });
    }),
  );

  router.get(
    '/media/:id/segments',
    asyncHandler(async (req, res) => {
      const segments = await deps.service.listMergeSegments(
        readMediaTaskId(req.params.id),
        currentPrincipal(res) ?? undefined,
      );
      res.status(200).json({ segments });
    }),
  );

  router.post(
    '/media/:id/merge',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const segments = readMediaMergeSegments(body.segments);
      const filename = readMediaMergeFilename(body.filename);
      const merge = await deps.service.mergeSegments(
        readMediaTaskId(req.params.id),
        { segments, ...(filename ? { filename } : {}) },
        currentPrincipal(res) ?? undefined,
      );
      res.status(200).json({ merge });
    }),
  );

  router.get(
    '/media/:id',
    asyncHandler(async (req, res) => {
      const task = deps.service.get(
        readMediaTaskId(req.params.id),
        currentPrincipal(res) ?? undefined,
      );
      if (!task) {
        throw new MediaError(404, 'MEDIA_TASK_NOT_FOUND', '媒体任务不存在');
      }
      res.status(200).json({ task });
    }),
  );

  router.post(
    '/media/:id/pause',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        task: await deps.service.pause(
          readMediaTaskId(req.params.id),
          currentPrincipal(res) ?? undefined,
        ),
      });
    }),
  );

  router.post(
    '/media/:id/resume',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        task: await deps.service.resume(
          readMediaTaskId(req.params.id),
          currentPrincipal(res) ?? undefined,
        ),
      });
    }),
  );

  router.post(
    '/media/:id/cancel',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        task: await deps.service.cancel(
          readMediaTaskId(req.params.id),
          currentPrincipal(res) ?? undefined,
        ),
      });
    }),
  );

  router.post(
    '/media/:id/retry',
    asyncHandler(async (req, res) => {
      res.status(200).json({
        task: await deps.service.retry(
          readMediaTaskId(req.params.id),
          currentPrincipal(res) ?? undefined,
        ),
      });
    }),
  );

  return router;
};
