import { z } from 'zod';
import { isHttpError } from '../core/errors';
import type {
  DownloadCore,
  GlobalStats,
  ServerConfig,
  TaskQueryStatus,
} from '../core/types';
import { MDXP_ERRORS, MDXP_METHODS, MDXP_PROTOCOL_VERSION } from './constants';
import {
  MDXP_FEATURE_REPORT,
  resolveEngineState,
} from './engineMapper';
import { toMdxpStats } from './statsMapper';
import { toMdxpTask } from './taskMapper';
import { MdxpError } from './types';

/** 处理器依赖 */
export interface MdxpHandlerDeps {
  /** 下载核心 */
  core: DownloadCore;
  /** 服务配置 */
  config: ServerConfig;
}

/** 任务查询状态映射 */
const QUERY_STATUS: Record<string, TaskQueryStatus> = {
  all: 'all',
  active: 'active',
  downloading: 'active',
  waiting: 'waiting',
  paused: 'waiting',
  stopped: 'stopped',
  completed: 'stopped',
  error: 'stopped',
};

/** 通用对象 */
const objectSchema = z.object({}).strict();

/** 任务标识 */
const taskIdSchema = z.object({ taskId: z.string().min(1).max(64) }).strict();

/** 移除任务参数 */
const taskRemoveSchema = z
  .object({
    taskId: z.string().min(1).max(64),
    deleteFiles: z.boolean().optional(),
  })
  .strict();

/** 任务列表参数 */
const taskListSchema = z
  .object({
    status: z.string().optional(),
    offset: z.number().int().min(0).optional(),
    limit: z.number().int().min(1).max(1000).optional(),
  })
  .strict();

/** 添加任务参数 */
const downloadAddSchema = z
  .object({
    kind: z.enum(['url', 'magnet']).optional(),
    uri: z.string().min(1).max(8192).optional(),
    uris: z.array(z.string().min(1).max(8192)).min(1).max(50).optional(),
    saveDir: z.string().min(1).max(4096).optional(),
    filename: z.string().min(1).max(512).optional(),
    headers: z
      .record(z.string().min(1).max(128), z.string().max(8192))
      .optional(),
    cookies: z
      .array(
        z
          .object({
            name: z.string().min(1).max(256),
            value: z.string().max(4096),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    referrer: z.string().max(8192).optional(),
    userAgent: z.string().max(512).optional(),
  })
  .strict();

/** 初始化参数 */
const initializeSchema = z
  .object({
    protocolVersion: z.string().optional(),
    client: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/** 判断是否为任务不存在错误 */
const isTaskNotFoundError = (error: unknown): boolean =>
  isHttpError(error) &&
  (error.code === 'NOT_FOUND' || error.code === 'TASK_NOT_FOUND');

/** 按过滤条件计算分页前总数 */
const resolveTaskTotal = (
  stats: GlobalStats,
  status: TaskQueryStatus,
): number => {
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

/** 将业务异常转换为 MDXP 错误 */
const mapError = (error: unknown): never => {
  if (error instanceof MdxpError) {
    throw error;
  }
  if (isHttpError(error)) {
    throw new MdxpError(
      isTaskNotFoundError(error)
        ? MDXP_ERRORS.resourceUnavailable
        : MDXP_ERRORS.invalidParams,
      error.message,
      error.statusCode,
      { appCode: error.code, retryable: false },
    );
  }
  throw new MdxpError(
    MDXP_ERRORS.internal,
    error instanceof Error ? error.message : '内部错误',
    500,
    { retryable: false },
  );
};

/** 读取任务 */
const requireTask = async (deps: MdxpHandlerDeps, taskId: string) => {
  try {
    return await deps.core.getTask(taskId);
  } catch (error) {
    return mapError(error);
  }
};

/** 读取任务，不存在时返回 null */
const findTask = async (deps: MdxpHandlerDeps, taskId: string) => {
  try {
    return await deps.core.getTask(taskId);
  } catch (error) {
    if (isTaskNotFoundError(error)) {
      return null;
    }
    return mapError(error);
  }
};

/**
 * 创建 MDXP 方法处理器
 * @param deps 依赖
 * @returns 方法处理器
 */
export const createMdxpHandlers = (deps: MdxpHandlerDeps) => {
  const handlers: Record<string, (params: unknown) => Promise<unknown>> = {
    [MDXP_METHODS.initialize]: async (params) => {
      initializeSchema.parse(params);
      return {
        protocolVersion: MDXP_PROTOCOL_VERSION,
        server: {
          name: 'yuna-download',
          version: process.env.npm_package_version ?? '0.0.0',
          runtime: process.platform,
        },
        capabilities: {
          taskList: true,
          taskGet: true,
          taskPause: true,
          taskResume: true,
          taskCancel: true,
          taskRemove: true,
          stats: true,
          engineStatus: true,
          downloadAdd: true,
          progress: true,
          cancellation: true,
        },
      };
    },
    [MDXP_METHODS.ping]: async (params) => {
      const input = z
        .object({ sentAt: z.number().optional() })
        .strict()
        .parse(params);
      return { sentAt: input.sentAt ?? null, recvAt: Date.now() };
    },
    [MDXP_METHODS.taskList]: async (params) => {
      const input = taskListSchema.parse(params);
      const status = input.status ?? 'all';
      const queryStatus = QUERY_STATUS[status];
      if (!queryStatus) {
        throw new MdxpError(MDXP_ERRORS.invalidParams, `未知任务状态：${status}`, 400);
      }
      const query = {
        status: queryStatus,
        offset: input.offset ?? 0,
        limit: Math.min(input.limit ?? 100, deps.config.maxTaskQuery),
      };
      try {
        const [tasks, stats] = await Promise.all([
          deps.core.listTasks(query),
          deps.core.getStats(),
        ]);
        return {
          tasks: tasks.map(toMdxpTask),
          total: resolveTaskTotal(stats, queryStatus),
          query,
        };
      } catch (error) {
        return mapError(error);
      }
    },
    [MDXP_METHODS.taskGet]: async (params) => {
      const input = taskIdSchema.parse(params);
      const task = await findTask(deps, input.taskId);
      return { task: task ? toMdxpTask(task) : null };
    },
    [MDXP_METHODS.taskPause]: async (params) => {
      const input = taskIdSchema.parse(params);
      try {
        await deps.core.pauseTask(input.taskId);
        return { ok: true };
      } catch (error) {
        return mapError(error);
      }
    },
    [MDXP_METHODS.taskResume]: async (params) => {
      const input = taskIdSchema.parse(params);
      try {
        await deps.core.resumeTask(input.taskId);
        return { ok: true };
      } catch (error) {
        return mapError(error);
      }
    },
    [MDXP_METHODS.taskCancel]: async (params) => {
      const input = taskIdSchema.parse(params);
      const task = await requireTask(deps, input.taskId);
      try {
        // info 活动/等待/暂停任务取消；已停止任务只清理记录，统一回执 cancelled
        if (task.status === 'active' || task.status === 'waiting' || task.status === 'paused') {
          await deps.core.cancelTask(input.taskId);
        } else {
          await deps.core.removeTask(input.taskId);
        }
        return {
          ok: true,
          taskId: input.taskId,
          cancelled: true,
          previousStatus: task.status,
        };
      } catch (error) {
        return mapError(error);
      }
    },
    [MDXP_METHODS.taskRemove]: async (params) => {
      const input = taskRemoveSchema.parse(params);
      const task = await requireTask(deps, input.taskId);
      try {
        if (task.status === 'active' || task.status === 'waiting' || task.status === 'paused') {
          await deps.core.cancelTask(input.taskId);
        } else {
          await deps.core.removeTask(input.taskId);
        }
        return {
          ok: true,
          deletedFiles: false,
          deleteFilesSupported: false,
          deleteFilesRequested: input.deleteFiles === true,
        };
      } catch (error) {
        return mapError(error);
      }
    },
    [MDXP_METHODS.statsGet]: async (params) => {
      objectSchema.parse(params);
      try {
        const stats = await deps.core.getStats();
        return toMdxpStats(stats);
      } catch (error) {
        return mapError(error);
      }
    },
    [MDXP_METHODS.engineStatus]: async (params) => {
      objectSchema.parse(params);
      try {
        const info = await deps.core.engineInfo();
        return {
          state: resolveEngineState(info),
          version: info.version,
          error: info.error || null,
          featureReport: { ...MDXP_FEATURE_REPORT },
        };
      } catch (error) {
        return mapError(error);
      }
    },
    [MDXP_METHODS.downloadAdd]: async (params) => {
      const input = downloadAddSchema.parse(params);
      const uris = input.uris ?? (input.uri ? [input.uri] : []);
      if (uris.length === 0) {
        throw new MdxpError(MDXP_ERRORS.invalidParams, '缺少下载地址', 400);
      }
      if (input.filename && uris.length > 1) {
        throw new MdxpError(MDXP_ERRORS.invalidParams, '多地址任务不能指定 filename', 400);
      }
      try {
        const gids = await deps.core.addTasks({
          uris,
          dir: input.saveDir,
          out: input.filename,
          headers: input.headers,
          cookies: input.cookies,
          referrer: input.referrer,
          userAgent: input.userAgent,
        });
        const first = gids[0];
        if (!first) {
          throw new MdxpError(MDXP_ERRORS.internal, '任务创建失败', 500);
        }
        const task = await deps.core.getTask(first);
        return { task: toMdxpTask(task), gids };
      } catch (error) {
        return mapError(error);
      }
    },
  };

  return handlers;
};

/** MDXP 方法处理器类型 */
export type MdxpHandlers = ReturnType<typeof createMdxpHandlers>;
