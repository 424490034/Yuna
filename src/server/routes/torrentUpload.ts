import express, { Router, type RequestHandler } from 'express';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import { HttpError } from '../core/errors';
import type { PluginHookDispatcher } from '../core/plugins';
import type { DownloadCore, ServerConfig } from '../core/types';
import { asyncHandler } from '../middleware/asyncHandler';
import {
  createTaskIdempotencyCache,
  createTorrentUploadIdempotencyMiddleware,
} from './idempotency';
import {
  assertTaskWrite,
  createTorrentTask,
} from './taskCreate';
import { readOptionalString } from './validation';
import { readPrincipal } from '../middleware/auth';

/** 支持的种子内容类型 */
export const TORRENT_UPLOAD_CONTENT_TYPES = [
  'application/x-bittorrent',
  'application/octet-stream',
];

/** 原始种子上传路由选项 */
export interface TorrentUploadRouterOptions {
  /** 服务配置 */
  config: ServerConfig;
  /** 下载核心 */
  core: DownloadCore;
  /** 创建前插件钩子 */
  hooks?: PluginHookDispatcher;
  /** 认证运行时 */
  services?: HeadlessAuthRuntime;
  /** 认证中间件 */
  auth: RequestHandler;
  /** CSRF 中间件 */
  csrf: RequestHandler;
  /** 平台目录守卫，需在认证后执行 */
  preHandle?: RequestHandler;
}

/**
 * 判断是否为请求体过大异常
 * @param error 原始异常
 * @returns 是否为超限
 */
const isPayloadTooLarge = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    type?: unknown;
  };
  return (
    record.type === 'entity.too.large' ||
    record.status === 413 ||
    record.statusCode === 413
  );
};

/**
 * 读取布尔查询参数
 * @param value 原始值
 * @returns 布尔值或 undefined
 */
const readPausedQuery = (value: unknown): boolean | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_QUERY', 'paused 必须为布尔值');
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  throw new HttpError(400, 'INVALID_QUERY', 'paused 必须为布尔值');
};

/**
 * 读取 JSON 对象查询参数
 * @param value 原始值
 * @returns 选项对象或 undefined
 */
const readOptionsQuery = (
  value: unknown,
): Record<string, unknown> | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_OPTIONS', 'options 必须为 JSON 对象');
  }
  const text = value.trim();
  if (!text) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'INVALID_OPTIONS', 'options 必须为 JSON 对象');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'INVALID_OPTIONS', 'options 必须为 JSON 对象');
  }
  return parsed as Record<string, unknown>;
};

/**
 * 创建原始种子上传路由
 * @param options 路由选项
 * @returns 路由实例
 */
export const createTorrentUploadRouter = (
  options: TorrentUploadRouterOptions,
): Router => {
  const router = Router();
  const { config, core, hooks, services, auth, csrf, preHandle } = options;
  const maxBytes = config.maxTorrentUploadBytes;
  const idempotency = createTorrentUploadIdempotencyMiddleware(
    createTaskIdempotencyCache({ ttlMs: 10 * 60 * 1000, maxEntries: 1000 }),
  );

  /** 校验内容类型 */
  const requireContentType: RequestHandler = (req, _res, next) => {
    if (!req.is(TORRENT_UPLOAD_CONTENT_TYPES)) {
      next(
        new HttpError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          '仅支持 application/x-bittorrent 或 application/octet-stream',
        ),
      );
      return;
    }
    next();
  };

  const rawParser = express.raw({
    type: TORRENT_UPLOAD_CONTENT_TYPES,
    limit: maxBytes,
  });

  /** 解析原始请求体并映射超限错误 */
  const parseTorrentBody: RequestHandler = (req, res, next) => {
    rawParser(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }
      if (isPayloadTooLarge(error)) {
        next(
          new HttpError(
            413,
            'PAYLOAD_TOO_LARGE',
            `种子文件超过上限 ${maxBytes} 字节`,
          ),
        );
        return;
      }
      next(error);
    });
  };

  router.post(
    '/',
    csrf,
    auth,
    requireContentType,
    ...(preHandle ? [preHandle] : []),
    parseTorrentBody,
    idempotency,
    asyncHandler(async (req, res) => {
      assertTaskWrite(req, res, services);
      const principal = readPrincipal(res);
      const dir = readOptionalString(req.query.dir, 'dir');
      const name = readOptionalString(req.query.name, 'name');
      const paused = readPausedQuery(req.query.paused);
      const requestedOptions = readOptionsQuery(req.query.options);
      const mergedOptions =
        paused === undefined
          ? requestedOptions
          : { ...(requestedOptions ?? {}), pause: paused ? 'true' : 'false' };
      const body: unknown = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new HttpError(400, 'EMPTY_PAYLOAD', '种子文件不能为空');
      }

      const result = await createTorrentTask(
        {
          core,
          config,
          hooks,
          services,
          principal,
        },
        {
          buffer: body,
          dir,
          uris: [],
          options: mergedOptions,
          name,
        },
      );
      res.status(201).json({
        gids: result.gids,
        count: result.gids.length,
        mode: 'torrent',
        infoHash: result.infoHash,
        reused: result.reused,
      });
    }),
  );

  return router;
};
