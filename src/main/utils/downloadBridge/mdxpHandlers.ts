import type { BridgeSubmissionService } from './bridgeSubmission';
import type { BridgeTaskController } from './bridgeTasks';
import {
  MDXP_API_VERSION,
  MDXP_DEFAULT_PAGE_SIZE,
  MDXP_ERRORS,
  MDXP_FEATURE_REPORT,
  MDXP_MAX_PAGE_SIZE,
  MDXP_METHODS,
} from './mdxpProtocol';
import {
  readOptionalInteger,
  readOptionalString,
  readParams,
  readTaskId,
} from './mdxpParams';
import type { MdxpEngineStatus } from './mdxpTypes';
import { MdxpError } from './mdxpTypes';
import {
  matchesStatusFilter,
  normalizeStatusFilter,
  toDetailFromSummary,
  toMdxpStats,
  toMdxpTask,
  type MdxpStatusFilter,
} from './mdxpTaskMapper';
import type { BridgeTaskDetail, StoredTrustedClient } from './types';

/** 处理器依赖 */
export interface MdxpHandlerDeps {
  /** 提交服务 */
  submission: BridgeSubmissionService;
  /** 本地任务控制器 */
  tasks?: BridgeTaskController;
  /** 引擎状态提供者 */
  getEngineStatus?: () => Promise<MdxpEngineStatus> | MdxpEngineStatus;
  /** 时钟 */
  now?: () => number;
}

/** 处理器签名 */
export type MdxpHandler = (
  params: unknown,
  client: StoredTrustedClient,
) => Promise<unknown>;

/** 读取任务控制器 */
const requireTasks = (deps: MdxpHandlerDeps): BridgeTaskController => {
  if (!deps.tasks) {
    throw new MdxpError(
      MDXP_ERRORS.resourceUnavailable,
      '本地任务接口尚未启用',
      503,
    );
  }
  return deps.tasks;
};

/** 读取扩展任务详情 */
const readDetails = async (
  deps: MdxpHandlerDeps,
): Promise<BridgeTaskDetail[]> => {
  const tasks = requireTasks(deps);
  if (tasks.details) {
    return tasks.details();
  }
  const result = await tasks.list('all');
  return result.tasks.map(toDetailFromSummary);
};

/** 读取单个扩展任务详情 */
const readDetail = async (deps: MdxpHandlerDeps, taskId: string) => {
  const tasks = requireTasks(deps);
  if (tasks.detail) {
    return tasks.detail(taskId);
  }
  const details = await readDetails(deps);
  return details.find((task) => task.id === taskId) ?? null;
};

/** 根据地址推断任务类型 */
const inferType = (url: string) => {
  if (url.startsWith('magnet:')) {
    return 'magnet' as const;
  }
  if (url.startsWith('ftp:') || url.startsWith('ftps:')) {
    return 'ftp' as const;
  }
  return 'http' as const;
};

/** 推导提交后的回退任务详情 */
const buildSubmittedDetail = (
  params: Record<string, unknown>,
  taskId: string,
) => {
  const url = typeof params.url === 'string' ? params.url : '';
  const filename = typeof params.filename === 'string' ? params.filename : '';
  const name = filename || url.split('/').pop() || taskId;
  return {
    id: taskId,
    type: inferType(url),
    name,
    status: 'queued' as const,
    bytesDone: 0,
    bytesTotal: 0,
    speedBps: 0,
    progress: 0,
    dir: '',
    error: null,
    errorCode: null,
    etaSec: null,
    createdAt: 0,
    finishedAt: 0,
    finalPath: null,
    infoHash: null,
  };
};

/**
 * 创建桌面桥 MDXP 方法处理器
 * @param deps 处理器依赖
 * @returns 方法处理器
 */
export const createMdxpHandlers = (
  deps: MdxpHandlerDeps,
): Record<string, MdxpHandler> => {
  const now = deps.now ?? Date.now;

  return {
    [MDXP_METHODS.initialize]: async (params) => {
      readParams(params);
      return {
        protocolVersion: MDXP_API_VERSION,
        server: {
          name: 'yuna-download-bridge',
          version: process.env.npm_package_version ?? '0.0.0',
          runtime: process.platform,
        },
        capabilities: { ...MDXP_FEATURE_REPORT },
        methods: Object.values(MDXP_METHODS),
      };
    },

    [MDXP_METHODS.ping]: async (params) => {
      const input = readParams(params);
      const sentAt =
        typeof input.sentAt === 'number' && Number.isFinite(input.sentAt)
          ? input.sentAt
          : null;
      return { sentAt, recvAt: now() };
    },

    [MDXP_METHODS.taskList]: async (params) => {
      const input = readParams(params);
      const status = readOptionalString(input, 'status') ?? 'all';
      const filter: MdxpStatusFilter = normalizeStatusFilter(status);
      const offset = readOptionalInteger(input, 'offset', 0, 0);
      const limit = readOptionalInteger(input, 'limit', MDXP_DEFAULT_PAGE_SIZE, 1);
      const details = await readDetails(deps);
      const filtered = details
        .map(toMdxpTask)
        .filter((task) => matchesStatusFilter(task.status, filter));
      return {
        tasks: filtered.slice(
          offset,
          offset + Math.min(limit, MDXP_MAX_PAGE_SIZE),
        ),
        total: filtered.length,
      };
    },

    [MDXP_METHODS.taskGet]: async (params) => {
      const input = readParams(params);
      const task = await readDetail(deps, readTaskId(input));
      return { task: task ? toMdxpTask(task) : null };
    },

    [MDXP_METHODS.taskPause]: async (params) => {
      const input = readParams(params);
      await requireTasks(deps).pause(readTaskId(input));
      return { ok: true };
    },

    [MDXP_METHODS.taskResume]: async (params) => {
      const input = readParams(params);
      await requireTasks(deps).resume(readTaskId(input));
      return { ok: true };
    },

    [MDXP_METHODS.taskRemove]: async (params) => {
      const input = readParams(params);
      await requireTasks(deps).remove(readTaskId(input));
      return { ok: true, deletedFiles: false, deleteFilesSupported: false };
    },

    [MDXP_METHODS.downloadCancel]: async (params) => {
      const input = readParams(params);
      await requireTasks(deps).remove(readTaskId(input));
      return { ok: true };
    },

    [MDXP_METHODS.downloadAdd]: async (params, client) => {
      const input = readParams(params);
      if (typeof input.url !== 'string' || !input.url.trim()) {
        throw new MdxpError(MDXP_ERRORS.invalidParams, '缺少下载地址', 400);
      }
      const result = await deps.submission.submit(client, input);
      const task =
        (await readDetail(deps, result.taskId)) ??
        buildSubmittedDetail(input, result.taskId);
      return {
        task: toMdxpTask(task),
        taskId: result.taskId,
        duplicate: result.duplicate,
      };
    },

    [MDXP_METHODS.statsGet]: async (params) => {
      readParams(params);
      const details = await readDetails(deps);
      return toMdxpStats(details.map(toMdxpTask));
    },

    [MDXP_METHODS.engineStatus]: async (params) => {
      readParams(params);
      const status = deps.getEngineStatus
        ? await deps.getEngineStatus()
        : { state: 'stopped' as const, version: null, error: null };
      return {
        state: status.state,
        version: status.version ?? null,
        error: status.error ?? null,
        featureReport: { ...MDXP_FEATURE_REPORT },
      };
    },
  };
};
