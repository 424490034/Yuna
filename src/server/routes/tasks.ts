import { Router } from 'express';
import { HttpError } from '../core/errors';
import { normalizeFileIndexes } from '../core/fileSelection';
import { normalizeTaskQuery, type TaskQueryInput } from '../core/taskQuery';
import { asyncHandler } from '../middleware/asyncHandler';
import type { RouteDeps } from './deps';
import {
  readBodyObject,
  readGid,
  readNumberArray,
  readOptions,
  readOptionalString,
  readStringArray,
} from './validation';

/**
 * 创建任务路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createTasksRouter = (deps: RouteDeps): Router => {
  const router = Router();

  router.get(
    '/tasks',
    asyncHandler(async (req, res) => {
      const query = normalizeTaskQuery(
        req.query as TaskQueryInput,
        deps.config.maxTaskQuery,
      );
      const tasks = await deps.core.listTasks(query);
      res.status(200).json({ tasks, query });
    }),
  );

  router.get(
    '/tasks/:gid',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      const task = await deps.core.getTask(gid);
      res.status(200).json({ task });
    }),
  );

  router.post(
    '/tasks',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const uris = readStringArray(body.uris, 'uris');
      if (uris.length === 0) {
        throw new HttpError(400, 'INVALID_URI_LIST', '下载地址列表不能为空');
      }
      const gids = await deps.core.addTasks({
        uris,
        dir: readOptionalString(body.dir, 'dir'),
        out: readOptionalString(body.out, 'out'),
        options: readOptions(body.options),
      });
      res.status(201).json({ gids, count: gids.length });
    }),
  );

  router.post(
    '/tasks/pause-all',
    asyncHandler(async (_req, res) => {
      await deps.core.pauseAll();
      res.status(200).json({ paused: true });
    }),
  );

  router.post(
    '/tasks/resume-all',
    asyncHandler(async (_req, res) => {
      await deps.core.resumeAll();
      res.status(200).json({ resumed: true });
    }),
  );

  router.post(
    '/tasks/clear-stopped',
    asyncHandler(async (_req, res) => {
      await deps.core.clearStopped();
      res.status(200).json({ cleared: true });
    }),
  );

  router.post(
    '/tasks/:gid/select-files',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      const body = readBodyObject(req.body);
      const selected = normalizeFileIndexes(
        readNumberArray(body.indexes, 'indexes'),
      );
      await deps.core.setTaskFiles(gid, selected);
      res.status(200).json({ gid, selected });
    }),
  );

  router.post(
    '/tasks/:gid/cancel',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      await deps.core.cancelTask(gid);
      res.status(200).json({ gid, cancelled: true });
    }),
  );

  router.post(
    '/tasks/:gid/pause',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      await deps.core.pauseTask(gid);
      res.status(200).json({ gid, paused: true });
    }),
  );

  router.post(
    '/tasks/:gid/resume',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      await deps.core.resumeTask(gid);
      res.status(200).json({ gid, resumed: true });
    }),
  );

  router.delete(
    '/tasks/:gid',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      await deps.core.removeTask(gid);
      res.status(200).json({ gid, removed: true });
    }),
  );

  return router;
};
