import { Router } from 'express';
import { BT_FILE_CAPABILITIES } from '../../main/utils/aria2/task/btFileOptions';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import type { StorageService } from '../core/btStorage/types';
import { HttpError } from '../core/errors';
import { asyncHandler } from '../middleware/asyncHandler';
import type { RouteDeps } from './deps';
import { assertTaskAccess } from './taskAccess';
import { assertTaskWrite } from './taskCreate';
import {
  readBodyObject,
  readGid,
  readOptionalBoolean,
} from './validation';

/** 校验路由选项 */
export interface TaskVerificationRouterOptions {
  /** 存储服务 */
  storage: StorageService;
}

/**
 * 创建 BT 文件校验路由
 * 复用 recheck 存储操作并提供持久化结果查询
 * @param _deps 路由依赖
 * @param services 认证运行时
 * @param options 路由选项
 * @returns 路由实例
 */
export const createTaskVerificationRouter = (
  _deps: RouteDeps,
  services: HeadlessAuthRuntime | undefined,
  options: TaskVerificationRouterOptions,
): Router => {
  const router = Router();
  const { storage } = options;

  router.post(
    '/tasks/:gid/verification',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      const body =
        req.body === undefined || req.body === null
          ? {}
          : readBodyObject(req.body);
      const resume = readOptionalBoolean(body.resume, 'resume');
      const result = await storage.start({
        gid,
        mode: 'recheck',
        ...(resume === undefined ? {} : { resume }),
      });
      res.status(202).json(result);
    }),
  );

  router.get(
    '/tasks/:gid/verification',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskAccess(req, res, services, gid);
      const verification = storage.getVerification(gid);
      if (!verification) {
        throw new HttpError(
          404,
          'TASK_VERIFICATION_NOT_FOUND',
          '任务尚无持久化校验结果',
        );
      }
      res.status(200).json({
        verification,
        capabilities: BT_FILE_CAPABILITIES,
      });
    }),
  );

  return router;
};
