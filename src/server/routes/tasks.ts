import { Router, type Request, type Response } from 'express';
import { HttpError } from '../core/errors';
import { normalizeFileIndexes } from '../core/fileSelection';
import { normalizeTaskQuery, type TaskQueryInput } from '../core/taskQuery';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import type { Principal } from '../auth/principal';
import { canManageAll } from '../auth/roles';
import { asyncHandler } from '../middleware/asyncHandler';
import {
  auditPermissionDenied,
  readPrincipal,
} from '../middleware/auth';
import type {
  BtDuplicatePolicy,
  MoveDirection,
  ReAddMode,
  TaskDto,
  TaskQuery,
  TaskQueryStatus,
} from '../core/types';
import type { PluginHookDispatcher } from '../core/plugins';
import type { NasTaskAccess } from '../platform/nas/task-access';
import type { NasIdentity } from '../platform/nas/types';
import type { RouteDeps } from './deps';
import {
  createTaskIdempotencyCache,
  createTaskIdempotencyMiddleware,
} from './idempotency';
import {
  applyBeforeCreate,
  assertTaskWrite,
  submitTorrentTask,
  toPluginOptions,
} from './taskCreate';
import {
  SeedTargetError,
  normalizeSeedTargetPatch,
  type SeedTargetPatch,
} from '../../main/utils/aria2/seedTarget';
import {
  BtFilePriorityUnsupportedError,
  assertBtFilePriority,
} from '../../main/utils/aria2/task/btFileOptions';
import {
  readBodyObject,
  readGid,
  readNumberArray,
  readOptions,
  readOptionalString,
  readStringArray,
} from './validation';

/** GID 格式 */
const GID_PATTERN = /^[0-9a-fA-F]{16}$/;

/** 单次批量处理上限 */
const MAX_BATCH_SIZE = 500;

/** 允许的移动方向 */
const MOVE_DIRECTIONS: MoveDirection[] = ['up', 'down', 'top', 'bottom'];

/** 允许的重加模式 */
const RE_ADD_MODES: ReAddMode[] = ['retry', 'redownload', 'reseed'];

/** 允许的 BT 去重策略 */
const DUPLICATE_POLICIES: BtDuplicatePolicy[] = [
  'reuse',
  'create-copy',
  'use-existing',
];

/** SSE 轮询间隔 */
const SSE_POLL_MS = 1000;

/** SSE 心跳间隔 */
const SSE_HEARTBEAT_MS = 15000;

/** 受限身份单次扫描上限 */
const MAX_TASK_SCAN = 5000;

/** 任务分页结果 */
interface TaskPageResult {
  /** 当前页任务 */
  tasks: TaskDto[];
  /** 状态总数 */
  total: number;
  /** 查询参数 */
  query: TaskQuery;
}

/**
 * 发送 SSE 帧
 * @param res 响应
 * @param event 事件名
 * @param data 数据
 */
const sendSseEvent = (res: Response, event: string, data: unknown): void => {
  if (res.writableEnded) {
    return;
  }
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

/** 任务路由 NAS 依赖 */
export interface TasksNasDeps {
  /** 任务输出访问校验 */
  taskAccess: NasTaskAccess;
  /** 读取 NAS 身份 */
  readNasIdentity: (res: Response) => NasIdentity | null;
}

/** 任务路由选项 */
export interface TasksRouterOptions {
  /** 创建前插件钩子 */
  hooks?: PluginHookDispatcher;
  /** NAS 平台依赖，operator 模式缺省 */
  nas?: TasksNasDeps;
}

/**
 * 读取任务 GID 数组
 * @param value 原始值
 * @returns 去重后的合法 GID
 */
const readGidArray = (value: unknown): string[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HttpError(400, 'INVALID_GID_LIST', '任务 GID 列表不能为空');
  }
  if (value.length > MAX_BATCH_SIZE) {
    throw new HttpError(
      400,
      'TOO_MANY_GIDS',
      `单次最多处理 ${MAX_BATCH_SIZE} 个任务`,
    );
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !GID_PATTERN.test(item)) {
      throw new HttpError(400, 'INVALID_GID', '任务 GID 非法');
    }
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
};

/**
 * 读取布尔字段
 * @param value 原始值
 * @param field 字段名
 * @param fallback 默认值
 * @returns 布尔值
 */
const readBoolean = (
  value: unknown,
  field: string,
  fallback: boolean,
): boolean => {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new HttpError(400, 'INVALID_BODY', `${field} 必须为布尔值`);
  }
  return value;
};

/**
 * 读取移动方向
 * @param value 原始值
 * @returns 移动方向
 */
const readDirection = (value: unknown): MoveDirection => {
  if (
    typeof value !== 'string' ||
    !MOVE_DIRECTIONS.includes(value as MoveDirection)
  ) {
    throw new HttpError(400, 'INVALID_DIRECTION', '不支持的移动方向');
  }
  return value as MoveDirection;
};

/**
 * 读取重加模式
 * @param value 原始值
 * @returns 重加模式
 */
const readReAddMode = (value: unknown): ReAddMode => {
  if (
    typeof value !== 'string' ||
    !RE_ADD_MODES.includes(value as ReAddMode)
  ) {
    throw new HttpError(400, 'INVALID_RE_ADD_MODE', '不支持的任务重加模式');
  }
  return value as ReAddMode;
};

/**
 * 读取 BT 去重策略
 * @param value 原始值
 * @returns 去重策略或 undefined
 */
const readDuplicatePolicy = (
  value: unknown,
): BtDuplicatePolicy | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (
    typeof value !== 'string' ||
    !DUPLICATE_POLICIES.includes(value as BtDuplicatePolicy)
  ) {
    throw new HttpError(400, 'INVALID_DUPLICATE_POLICY', '不支持的种子去重策略');
  }
  return value as BtDuplicatePolicy;
};

/**
 * 读取做种目标补丁
 * @param body 请求体
 * @returns 做种目标补丁
 */
const readSeedTargetPatch = (
  body: Record<string, unknown>,
): SeedTargetPatch => {
  const source =
    body.seedTarget && typeof body.seedTarget === 'object'
      ? (body.seedTarget as Record<string, unknown>)
      : body;
  try {
    return normalizeSeedTargetPatch(source);
  } catch (error) {
    if (error instanceof SeedTargetError) {
      throw new HttpError(400, 'INVALID_SEED_TARGET', error.message);
    }
    throw error;
  }
};

/**
 * 获取当前主体
 * @param res 响应
 * @returns 主体或 null
 */
const currentPrincipal = (res: Response): Principal | null =>
  readPrincipal(res);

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
  const principal = currentPrincipal(res);
  if (!services || !principal) {
    return;
  }
  if (!services.ownership.canAccess(principal, gid)) {
    auditPermissionDenied(services.audit, req, principal, `task:${gid}`);
    throw new HttpError(403, 'PERMISSION_DENIED', '无权访问该任务');
  }
};

/**
 * 断言批量任务可操作
 * @param req 请求
 * @param res 响应
 * @param services 认证运行时
 * @param gids 任务 GID 列表
 */
const assertBatchAccess = (
  req: Request,
  res: Response,
  services: HeadlessAuthRuntime | undefined,
  gids: string[],
): void => {
  const principal = currentPrincipal(res);
  if (!services || !principal) {
    return;
  }
  const denied = gids.find((gid) => !services.ownership.canAccess(principal, gid));
  if (denied) {
    auditPermissionDenied(services.audit, req, principal, `task:${denied}`);
    throw new HttpError(403, 'PERMISSION_DENIED', '无权访问部分任务');
  }
};

/**
 * 断言具备全局管理权限
 * @param req 请求
 * @param res 响应
 * @param services 认证运行时
 */
const assertGlobalManage = (
  req: Request,
  res: Response,
  services?: HeadlessAuthRuntime,
): void => {
  const principal = currentPrincipal(res);
  if (!services || !principal) {
    return;
  }
  if (!canManageAll(principal.roles)) {
    auditPermissionDenied(services.audit, req, principal, 'tasks:global');
    throw new HttpError(403, 'PERMISSION_DENIED', '权限不足');
  }
};

/**
 * 认领新任务归属
 * @param services 认证运行时
 * @param res 响应
 * @param gids 任务 GID 列表
 */
const claimTasks = (
  services: HeadlessAuthRuntime | undefined,
  res: Response,
  gids: string[],
): void => {
  if (!services) {
    return;
  }
  const principal = currentPrincipal(res);
  if (!principal) {
    return;
  }
  services.ownership.claimMany(gids, principal);
};

/**
 * 创建任务路由
 * @param deps 路由依赖
 * @param services 认证运行时
 * @param options 路由选项
 * @returns 路由实例
 */
export const createTasksRouter = (
  deps: RouteDeps,
  services?: HeadlessAuthRuntime,
  options: TasksRouterOptions = {},
): Router => {
  const router = Router();
  const { hooks, nas } = options;
  const idempotency = createTaskIdempotencyMiddleware(
    createTaskIdempotencyCache({ ttlMs: 10 * 60 * 1000, maxEntries: 1000 }),
  );

  /**
   * 读取状态对应的任务总数
   * @param status 查询状态
   * @returns 任务总数
   */
  const readTaskTotal = async (status: TaskQueryStatus): Promise<number> => {
    const stats = await deps.core.getStats();
    if (status === 'active') {
      return stats.numActive;
    }
    if (status === 'waiting') {
      return stats.numWaiting;
    }
    if (status === 'stopped') {
      return stats.numStopped;
    }
    return stats.numActive + stats.numWaiting + stats.numStopped;
  };

  /**
   * 读取任务分页结果
   * @param query 查询参数
   * @param principal 当前身份
   * @returns 分页结果
   */
  const loadTaskPage = async (
    query: TaskQuery,
    principal: Principal | null,
  ): Promise<TaskPageResult> => {
    const restricted = Boolean(
      services && principal && !canManageAll(principal.roles),
    );
    if (!services || !principal || !restricted) {
      const tasks = await deps.core.listTasks(query);
      return {
        tasks,
        total: await readTaskTotal(query.status),
        query,
      };
    }

    const chunk = Math.max(1, Math.min(100, deps.config.maxTaskQuery));
    const visible: TaskDto[] = [];
    let cursor = 0;
    while (cursor < MAX_TASK_SCAN) {
      const page = await deps.core.listTasks({
        ...query,
        offset: cursor,
        limit: chunk,
      });
      visible.push(...services.ownership.filterAccessible(principal, page));
      cursor += page.length;
      if (page.length < chunk) {
        break;
      }
    }
    return {
      tasks: visible.slice(query.offset, query.offset + query.limit),
      total: visible.length,
      query,
    };
  };

  /**
   * 挂载任务 SSE 事件流
   * @param req 请求
   * @param res 响应
   * @param query 查询参数
   * @param principal 当前身份
   */
  const attachTaskEvents = async (
    req: Request,
    res: Response,
    query: TaskQuery,
    principal: Principal | null,
  ): Promise<void> => {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-store');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.write(': connected\n\n');

    let running = false;
    let closed = false;
    let lastSignature = '';
    let timer: ReturnType<typeof setInterval> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;

    /** 清理轮询与心跳 */
    const cleanup = (): void => {
      closed = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      if (!res.writableEnded) {
        res.end();
      }
    };
    req.on('close', cleanup);
    res.on('close', cleanup);

    /** 推送一轮任务分页 */
    const tick = async (): Promise<void> => {
      if (running || closed || res.writableEnded) {
        return;
      }
      running = true;
      try {
        const page = await loadTaskPage(query, principal);
        const signature = JSON.stringify(page);
        if (signature !== lastSignature) {
          lastSignature = signature;
          sendSseEvent(res, 'tasks', page);
        }
      } catch (error) {
        sendSseEvent(res, 'error', {
          message: error instanceof Error ? error.message : '任务事件读取失败',
        });
      } finally {
        running = false;
      }
    };

    await tick();
    if (closed || res.writableEnded) {
      return;
    }
    timer = setInterval(() => {
      void tick();
    }, SSE_POLL_MS);
    timer.unref?.();
    heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, SSE_HEARTBEAT_MS);
    heartbeat.unref?.();
  };

  /**
   * 校验 NAS 身份对任务输出文件的删除权限
   * @param nas NAS 依赖
   * @param res 响应
   * @param gids 任务 GID 列表
   */
  const assertNasDeletable = async (
    nasDeps: TasksNasDeps,
    res: Response,
    gids: string[],
  ): Promise<void> => {
    const identity = nasDeps.readNasIdentity(res);
    const principal = currentPrincipal(res);
    if (!identity || !principal) {
      throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
    }
    for (const gid of gids) {
      const task = await deps.core.getTask(gid).catch((error: unknown) => {
        if (error instanceof HttpError && error.statusCode === 404) {
          return null;
        }
        throw error;
      });
      if (!task) {
        continue;
      }
      await nasDeps.taskAccess.authorizeOutputs(
        identity,
        principal,
        {
          gid,
          dir: task.dir,
          files: task.files.map((file) => file.path),
        },
        'deletable',
      );
    }
  };

  router.get(
    '/tasks',
    asyncHandler(async (req, res) => {
      const query = normalizeTaskQuery(
        req.query as TaskQueryInput,
        deps.config.maxTaskQuery,
      );
      const principal = currentPrincipal(res);
      res.status(200).json(await loadTaskPage(query, principal));
    }),
  );

  router.get(
    '/tasks/events',
    asyncHandler(async (req, res) => {
      const query = normalizeTaskQuery(
        req.query as TaskQueryInput,
        deps.config.maxTaskQuery,
      );
      const principal = currentPrincipal(res);
      await attachTaskEvents(req, res, query, principal);
    }),
  );

  router.get(
    '/tasks/:gid/inspector',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskAccess(req, res, services, gid);
      const task = await deps.core.getTaskInspector(gid);
      res.status(200).json({ task });
    }),
  );

  router.get(
    '/tasks/:gid',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskAccess(req, res, services, gid);
      const task = await deps.core.getTask(gid);
      res.status(200).json({ task });
    }),
  );

  router.post(
    '/tasks',
    idempotency,
    asyncHandler(async (req, res) => {
      assertTaskWrite(req, res, services);
      const body = readBodyObject(req.body);
      const torrent = readOptionalString(body.torrent, 'torrent');
      const metalink = readOptionalString(body.metalink, 'metalink');
      const uris = readStringArray(body.uris, 'uris');
      const duplicatePolicy = readDuplicatePolicy(body.duplicatePolicy);

      if (torrent && metalink) {
        throw new HttpError(
          400,
          'MIXED_TASK_SOURCE',
          'torrent 与 metalink 不能同时提交',
        );
      }
      if (metalink && uris.length > 0) {
        throw new HttpError(
          400,
          'MIXED_TASK_SOURCE',
          'metalink 不能与 uris 同时提交',
        );
      }

      const requestedDir = readOptionalString(body.dir, 'dir');
      const requestedOptions = readOptions(body.options);
      const requestedOut = readOptionalString(body.out, 'out');
      const prepared = await applyBeforeCreate(hooks, {
        taskType: torrent ? 'torrent' : metalink ? 'metalink' : 'uri',
        uris,
        saveDir: requestedDir?.trim() || deps.config.downloadDir,
        outs: requestedOut ? [requestedOut] : undefined,
        options: toPluginOptions(requestedOptions),
      });
      const dir = hooks ? prepared.saveDir : requestedDir;
      const options = hooks ? prepared.options : requestedOptions;
      const effectiveUris = hooks ? prepared.uris : uris;
      const effectiveOut = hooks
        ? (prepared.outs?.[0] ?? requestedOut)
        : requestedOut;

      if (torrent) {
        const result = await submitTorrentTask(
          {
            core: deps.core,
            services,
            principal: currentPrincipal(res),
          },
          {
            torrent,
            dir,
            uris: effectiveUris,
            options,
            duplicatePolicy,
          },
        );
        res.status(201).json({
          gids: result.gids,
          count: result.gids.length,
          mode: 'torrent',
          infoHash: result.infoHash,
          reused: result.reused,
        });
        return;
      }

      if (metalink) {
        const gids = await deps.core.addMetalinkTasks({
          metalink,
          dir,
          options,
        });
        claimTasks(services, res, gids);
        res.status(201).json({ gids, count: gids.length, mode: 'metalink' });
        return;
      }

      if (effectiveUris.length === 0) {
        throw new HttpError(400, 'INVALID_URI_LIST', '下载地址列表不能为空');
      }
      const gids = await deps.core.addTasks({
        uris: effectiveUris,
        dir,
        out: effectiveOut,
        options,
        duplicatePolicy,
      });
      claimTasks(services, res, gids);
      res.status(201).json({ gids, count: gids.length });
    }),
  );

  router.post(
    '/tasks/batch/pause',
    asyncHandler(async (req, res) => {
      const gids = readGidArray(readBodyObject(req.body).gids);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      res.status(200).json(await deps.core.batchPause(gids));
    }),
  );

  router.post(
    '/tasks/batch/resume',
    asyncHandler(async (req, res) => {
      const gids = readGidArray(readBodyObject(req.body).gids);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      res.status(200).json(await deps.core.batchResume(gids));
    }),
  );

  router.post(
    '/tasks/batch/remove',
    asyncHandler(async (req, res) => {
      const gids = readGidArray(readBodyObject(req.body).gids);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      res.status(200).json(await deps.core.batchRemove(gids));
    }),
  );

  router.post(
    '/tasks/batch/move',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const gids = readGidArray(body.gids);
      const direction = readDirection(body.direction);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      res.status(200).json(await deps.core.moveTasks({ gids, direction }));
    }),
  );

  router.post(
    '/tasks/batch/re-add',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const gids = readGidArray(body.gids);
      const mode = readReAddMode(body.mode);
      const overwrite = readBoolean(body.overwrite, 'overwrite', false);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      const result = await deps.core.reAddTasks({ gids, mode, overwrite });
      claimTasks(
        services,
        res,
        result.results
          .map((item) => item.newGid)
          .filter((gid): gid is string => Boolean(gid)),
      );
      res.status(200).json(result);
    }),
  );

  router.post(
    '/tasks/batch/stop-seeding',
    asyncHandler(async (req, res) => {
      const gids = readGidArray(readBodyObject(req.body).gids);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      res.status(200).json(await deps.core.stopSeeding(gids));
    }),
  );

  router.post(
    '/tasks/batch/seed-target',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const gids = readGidArray(body.gids);
      const patch = readSeedTargetPatch(body);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      res.status(200).json(
        await deps.core.updateSeedTargets({ gids, patch }),
      );
    }),
  );

  router.post(
    '/tasks/batch/delete-files',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const gids = readGidArray(body.gids);
      const deleteFiles = readBoolean(body.deleteFiles, 'deleteFiles', true);
      assertTaskWrite(req, res, services);
      assertBatchAccess(req, res, services, gids);
      if (deleteFiles && nas) {
        await assertNasDeletable(nas, res, gids);
      }
      res.status(200).json(await deps.core.deleteFiles({ gids, deleteFiles }));
    }),
  );

  router.post(
    '/tasks/pause-all',
    asyncHandler(async (req, res) => {
      assertGlobalManage(req, res, services);
      await deps.core.pauseAll();
      res.status(200).json({ paused: true });
    }),
  );

  router.post(
    '/tasks/resume-all',
    asyncHandler(async (req, res) => {
      assertGlobalManage(req, res, services);
      await deps.core.resumeAll();
      res.status(200).json({ resumed: true });
    }),
  );

  router.post(
    '/tasks/clear-stopped',
    asyncHandler(async (req, res) => {
      assertGlobalManage(req, res, services);
      await deps.core.clearStopped();
      res.status(200).json({ cleared: true });
    }),
  );

  router.post(
    '/tasks/:gid/seed-target',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      const patch = readSeedTargetPatch(readBodyObject(req.body));
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      res.status(200).json(
        await deps.core.updateSeedTarget({ gid, patch }),
      );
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
      const priority = readOptionalString(body.priority, 'priority');
      try {
        assertBtFilePriority(priority);
      } catch (error) {
        if (error instanceof BtFilePriorityUnsupportedError) {
          throw new HttpError(400, error.code, error.message);
        }
        throw error;
      }
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      if (nas) {
        const identity = nas.readNasIdentity(res);
        const principal = currentPrincipal(res);
        if (!identity || !principal) {
          throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
        }
        const task = await deps.core.getTask(gid);
        await nas.taskAccess.authorizeSelection(
          identity,
          principal,
          {
            gid,
            dir: task.dir,
            files: task.files.map((file) => ({
              index: file.index,
              path: file.path,
            })),
          },
          selected,
        );
      }
      await deps.core.setTaskFiles(gid, selected);
      res.status(200).json({ gid, selected });
    }),
  );

  router.post(
    '/tasks/:gid/cancel',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      await deps.core.cancelTask(gid);
      res.status(200).json({ gid, cancelled: true });
    }),
  );

  router.post(
    '/tasks/:gid/pause',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      await deps.core.pauseTask(gid);
      res.status(200).json({ gid, paused: true });
    }),
  );

  router.post(
    '/tasks/:gid/resume',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      await deps.core.resumeTask(gid);
      res.status(200).json({ gid, resumed: true });
    }),
  );

  router.delete(
    '/tasks/:gid',
    asyncHandler(async (req, res) => {
      const gid = readGid(req.params.gid);
      assertTaskWrite(req, res, services);
      assertTaskAccess(req, res, services, gid);
      await deps.core.removeTask(gid);
      res.status(200).json({ gid, removed: true });
    }),
  );

  return router;
};
