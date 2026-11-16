import { Router } from 'express';
import { HttpError } from '../../core/errors';
import { asyncHandler } from '../../middleware/asyncHandler';
import { readPrincipal } from '../../middleware/auth';
import { canManageAll } from '../../auth/roles';
import type { RouteDeps } from '../../routes/deps';
import { readBodyObject, readOptionalString } from '../../routes/validation';
import { readNasIdentity } from './middleware';
import type { NasTaskAccess } from './task-access';
import type { NasPlatformRuntime } from './types';

/** GID 格式 */
const GID_PATTERN = /^[0-9a-fA-F]{16}$/;

/** NAS 路由选项 */
export interface NasRouterOptions {
  /** 平台运行时 */
  runtime: NasPlatformRuntime;
  /** 任务访问校验 */
  taskAccess: NasTaskAccess;
  /** 路由依赖 */
  deps: RouteDeps;
}

/**
 * 读取任务 GID
 * @param value 原始值
 * @returns 合法 GID
 */
const readGid = (value: string): string => {
  if (!GID_PATTERN.test(value)) {
    throw new HttpError(400, 'INVALID_GID', '任务 GID 非法');
  }
  return value;
};

/**
 * 读取文件权限
 * @param value 原始值
 * @returns 权限
 */
const readPermission = (value: unknown): 'readable' | 'deletable' => {
  if (value === undefined || value === null || value === '') {
    return 'readable';
  }
  if (value === 'readable' || value === 'deletable') {
    return value;
  }
  throw new HttpError(400, 'INVALID_PERMISSION', '不支持的文件权限');
};

/**
 * 创建 NAS 平台路由
 * @param options 选项
 * @returns 路由实例
 */
export const createNasRouter = (options: NasRouterOptions): Router => {
  const router = Router();

  router.get(
    '/nas/status',
    asyncHandler(async (_req, res) => {
      const identity = readNasIdentity(res);
      const principal = readPrincipal(res);
      if (!identity || !principal) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const roots = await options.runtime.files
        .browse(identity)
        .then((entries) => entries.map((entry) => entry.path))
        .catch(() => []);
      res.status(200).json({
        mode: 'nas',
        platform: identity.platform,
        user: {
          id: principal.id,
          username: principal.username,
          administrator: identity.administrator,
          roles: [...principal.roles],
        },
        canManageAll: canManageAll(principal.roles),
        roots,
      });
    }),
  );

  router.get(
    '/nas/browse',
    asyncHandler(async (req, res) => {
      const identity = readNasIdentity(res);
      if (!identity) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const path = readOptionalString(req.query.path, 'path');
      const entries = await options.runtime.files.browse(identity, path);
      res.status(200).json({ path: path || '', entries });
    }),
  );

  router.post(
    '/nas/files/remove',
    asyncHandler(async (req, res) => {
      const identity = readNasIdentity(res);
      if (!identity) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const body = readBodyObject(req.body);
      const path = readOptionalString(body.path, 'path');
      if (!path) {
        throw new HttpError(400, 'INVALID_NAS_PATH', 'NAS 路径不能为空');
      }
      await options.runtime.files.remove(identity, path);
      res.status(200).json({ path, removed: true });
    }),
  );

  router.post(
    '/nas/tasks/:gid/authorize',
    asyncHandler(async (req, res) => {
      const identity = readNasIdentity(res);
      const principal = readPrincipal(res);
      if (!identity || !principal) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const gid = readGid(
        typeof req.params.gid === 'string' ? req.params.gid : '',
      );
      const body = readBodyObject(req.body);
      const permission = readPermission(body.permission);
      const task = await options.deps.core.getTask(gid);
      const report = await options.taskAccess.authorizeOutputs(
        identity,
        principal,
        {
          gid,
          dir: task.dir,
          files: task.files.map((file) => file.path),
        },
        permission,
      );
      res.status(200).json({ gid, permission, ...report });
    }),
  );

  return router;
};
