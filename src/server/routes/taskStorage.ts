import { Router, type Request, type Response } from 'express';
import { HttpError } from '../core/errors';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import type { Principal } from '../auth/principal';
import type { StorageService } from '../core/btStorage/types';
import type { BtStorageMode } from '../core/btStorage/types';
import { asyncHandler } from '../middleware/asyncHandler';
import { auditPermissionDenied, readPrincipal } from '../middleware/auth';
import type { RouteDeps } from './deps';
import { assertTaskWrite } from './taskCreate';
import type { TasksNasDeps } from './tasks';
import { readBodyObject, readGid, readOptionalString } from './validation';

/** 支持的操作模式 */
const STORAGE_MODES: BtStorageMode[] = ['move', 'locate', 'recheck'];

/** 操作标识格式 */
const OPERATION_ID_PATTERN = /^[0-9a-zA-Z-]{1,128}$/;

/** 存储路由选项 */
export interface TaskStorageRouterOptions {
  /** 存储服务 */
  storage: StorageService;
  /** NAS 平台依赖，operator 模式缺省 */
  nas?: TasksNasDeps;
}

/**
 * 读取操作模式
 * @param value 原始值
 * @returns 操作模式
 */
const readMode = (value: unknown): BtStorageMode => {
  if (
    typeof value !== 'string' ||
    !STORAGE_MODES.includes(value as BtStorageMode)
  ) {
    throw new HttpError(400, 'INVALID_STORAGE_MODE', '不支持的存储操作模式');
  }
  return value as BtStorageMode;
};

/**
 * 读取操作标识
 * @param value 原始值
 * @returns 操作标识
 */
const readOperationId = (value: unknown): string => {
  if (typeof value !== 'string' || !OPERATION_ID_PATTERN.test(value)) {
    throw new HttpError(400, 'INVALID_OPERATION_ID', '操作标识非法');
  }
  return value;
};

/**
 * 读取可选布尔字段
 * @param value 原始值
 * @param field 字段名
 * @returns 布尔值或 undefined
 */
const readOptionalBoolean = (
  value: unknown,
  field: string,
): boolean | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'INVALID_BODY', `${field} 必须为布尔值`);
  }
  return value;
};

/**
 * 断言可操作指定任务
 * @param req 请求
 * @param res 响应
 * @param services 认证运行时
 * @param gid 任务 GID
 */
const assertTaskAccess = (
  req: Request,
  res: Response,
  services: HeadlessAuthRuntime | undefined,
  gid: string,
): void => {
  const principal = readPrincipal(res);
  if (!services || !principal) {
    return;
  }
  if (!services.ownership.canAccess(principal, gid)) {
    auditPermissionDenied(services.audit, req, principal, `task:${gid}`);
    throw new HttpError(403, 'PERMISSION_DENIED', '无权访问该任务');
  }
};

/**
 * 校验 NAS 身份可操作任务输出
 * @param req 请求
 * @param res 响应
 * @param deps 路由依赖
 * @param nas NAS 依赖
 * @param gid 任务 GID
 */
const assertNasAccess = async (
  req: Request,
  res: Response,
  deps: RouteDeps,
  nas: TasksNasDeps,
  gid: string,
): Promise<void> => {
  const identity = nas.readNasIdentity(res);
  const principal: Principal | null = readPrincipal(res);
  if (!identity || !principal) {
    throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
  }
  const task = await deps.core.getTask(gid).catch((error: unknown) => {
    if (error instanceof HttpError && error.statusCode === 404) {
      return null;
    }
    throw error;
  });
  if (!task) {
    return;
  }
  await nas.taskAccess.authorizeOutputs(
    identity,
    principal,
    { gid, dir: task.dir, files: task.files.map((file) => file.path) },
    'deletable',
  );
};

/**
 * 创建任务存储路由
 * @param deps 路由依赖
 * @param services 认证运行时
 * @param options 路由选项
 * @returns 路由实例
 */
export const createTaskStorageRouter = (
  deps: RouteDeps,
  services: HeadlessAuthRuntime | undefined,
  options: TaskStorageRouterOptions,
): Router => {
  const router = Router();
  const { storage, nas } = options;

  router.post(
    '/tasks/:gid/storage',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      const body = readBodyObject(req.body);
      const mode = readMode(body.mode);
      const directory = readOptionalString(body.directory, 'directory');
      const name = readOptionalString(body.name, 'name');
      const resume = readOptionalBoolean(body.resume, 'resume');
      if (mode !== 'recheck' && !directory) {
        throw new HttpError(400, 'STORAGE_TARGET_REQUIRED', '缺少目标目录');
      }
      if (nas && mode !== 'recheck') {
        await assertNasAccess(req, res, deps, nas, gid);
      }
      const result = await storage.start({
        gid,
        mode,
        ...(directory ? { directory } : {}),
        ...(name ? { name } : {}),
        ...(resume === undefined ? {} : { resume }),
      });
      res.status(202).json(result);
    }),
  );

  router.get(
    '/tasks/:gid/storage/:operationId',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      const operationId = readOperationId(req.params.operationId);
      assertTaskAccess(req, res, services, gid);
      const operation = storage.get(gid, operationId);
      if (!operation) {
        throw new HttpError(
          404,
          'STORAGE_OPERATION_NOT_FOUND',
          '存储操作不存在',
        );
      }
      res.status(200).json({ operation });
    }),
  );

  router.post(
    '/tasks/:gid/storage/:operationId/cancel',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      const operationId = readOperationId(req.params.operationId);
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      const operation = storage.get(gid, operationId);
      if (!operation) {
        throw new HttpError(
          404,
          'STORAGE_OPERATION_NOT_FOUND',
          '存储操作不存在',
        );
      }
      if (operation.state !== 'running') {
        throw new HttpError(
          409,
          'STORAGE_OPERATION_NOT_RUNNING',
          '存储操作已结束，无法取消',
        );
      }
      const cancelled = storage.cancel(gid, operationId);
      res.status(200).json({ operationId, cancelled });
    }),
  );

  return router;
};
