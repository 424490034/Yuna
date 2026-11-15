import { toAria2Detail } from './bridgeAria2TaskMapper';
import { toMediaDetail } from './bridgeMediaTaskMapper';
import { BridgeError } from './errors';
import { assertTaskId, readList, toSummaryView } from './bridgeTaskUtils';
import type {
  MediaDownloadTask,
  MediaDownloader,
} from './mediaDownloadTypes';
import type { BridgeTaskDetail, BridgeTaskListResult } from './types';

/** Maximum tasks returned in one list request */
const MAX_TASKS = 100;

/** Maximum tasks fetched from each aria2 queue */
const FETCH_PAGE_SIZE = 200;

/** Minimal engine client shape used by the bridge */
export interface BridgeTaskEngineClient {
  /** Active tasks */
  fetchActiveTaskList(params: { keys?: string[] }): Promise<unknown> | undefined;
  /** Waiting tasks */
  fetchWaitingTaskList(params: {
    offset?: number;
    num?: number;
    keys?: string[];
  }): Promise<unknown> | undefined;
  /** Stopped tasks */
  fetchStoppedTaskList(params: {
    offset?: number;
    num?: number;
    keys?: string[];
  }): Promise<unknown> | undefined;
  /** Pause task */
  pauseTask(params: { gid: string }): Promise<unknown> | undefined;
  /** Resume task */
  resumeTask(params: { gid: string }): Promise<unknown> | undefined;
  /** Remove task */
  removeTask(params: { gid: string }): Promise<unknown> | undefined;
  /** Remove a completed task record */
  removeTaskResult(gid: string): Promise<unknown> | undefined;
}

/** Task controller consumed by the local bridge */
export interface BridgeTaskController {
  /** List tasks */
  list(status?: string): Promise<BridgeTaskListResult>;
  /** List extended task details for the MDXP facade */
  details?(): Promise<BridgeTaskDetail[]>;
  /** Read one extended task detail for the MDXP facade */
  detail?(taskId: string): Promise<BridgeTaskDetail | null>;
  /** Pause task */
  pause(taskId: string): Promise<void>;
  /** Resume task */
  resume(taskId: string): Promise<void>;
  /** Remove task */
  remove(taskId: string): Promise<void>;
}

/** Task controller options */
export interface BridgeTaskControllerOptions {
  /** Resolve current engine client */
  getClient: () => BridgeTaskEngineClient | undefined;
  /** Resolve shared media downloader */
  getMediaDownloader?: () => MediaDownloader | undefined;
}

/**
 * Create local bridge task controller backed by aria2
 * @param options Controller options
 * @returns Task controller
 */
export const createBridgeTaskController = (
  options: BridgeTaskControllerOptions,
): BridgeTaskController => {
  const { getClient, getMediaDownloader } = options;

  /**
   * 按标识查找媒体任务
   * @param taskId 任务标识
   * @returns 媒体下载器与任务
   */
  const findMediaTask = (
    taskId: string,
  ): { downloader: MediaDownloader; task: MediaDownloadTask } | undefined => {
    const normalized = taskId.trim();
    if (!normalized) {
      return undefined;
    }
    const downloader = getMediaDownloader?.();
    const task = downloader?.get(normalized);
    return downloader && task ? { downloader, task } : undefined;
  };

  /**
   * Require an active engine client
   * @returns Engine client
   */
  const requireClient = (): BridgeTaskEngineClient => {
    const client = getClient();
    if (!client) {
      throw new BridgeError('engine-unavailable', '下载引擎尚未就绪', 503);
    }
    return client;
  };

  /**
   * Execute a task action
   * @param taskId Task identifier
   * @param action Client action
   */
  const runAction = async (
    taskId: string,
    action: (client: BridgeTaskEngineClient, gid: string) => Promise<unknown> | undefined,
  ): Promise<void> => {
    const client = requireClient();
    const gid = assertTaskId(taskId);
    try {
      const result = action(client, gid);
      if (result) {
        await result;
      }
    } catch (error) {
      if (error instanceof BridgeError) {
        throw error;
      }
      throw new BridgeError(
        'protocol',
        error instanceof Error ? error.message : '任务操作失败',
        400,
      );
    }
  };

  /**
   * 汇总媒体与 aria2 任务详情
   * @returns 扩展任务列表
   */
  const collectDetails = async (): Promise<BridgeTaskDetail[]> => {
    const mediaDetails = (getMediaDownloader?.()?.list() ?? []).map(
      toMediaDetail,
    );
    const client = getClient();
    let aria2Details: BridgeTaskDetail[] = [];
    if (client) {
      const [active, waiting, stopped] = await Promise.all([
        readList(client.fetchActiveTaskList({})),
        readList(
          client.fetchWaitingTaskList({ offset: 0, num: FETCH_PAGE_SIZE }),
        ),
        readList(
          client.fetchStoppedTaskList({ offset: 0, num: FETCH_PAGE_SIZE }),
        ),
      ]);
      aria2Details = [...active, ...waiting, ...stopped]
        .map(toAria2Detail)
        .filter((task): task is BridgeTaskDetail => task !== undefined);
    }
    const seen = new Set<string>();
    return [...mediaDetails, ...aria2Details].filter((task) => {
      if (seen.has(task.id)) {
        return false;
      }
      seen.add(task.id);
      return true;
    });
  };

  return {
    async list(status?: string): Promise<BridgeTaskListResult> {
      const wanted = status && status !== 'all' ? status : '';
      const tasks = (await collectDetails())
        .filter((task) => !wanted || task.status === wanted)
        .slice(0, MAX_TASKS)
        .map(toSummaryView);
      return { tasks };
    },

    async details(): Promise<BridgeTaskDetail[]> {
      return collectDetails();
    },

    async detail(taskId: string): Promise<BridgeTaskDetail | null> {
      const normalized = taskId.trim();
      if (!normalized) {
        return null;
      }
      const tasks = await collectDetails();
      return tasks.find((task) => task.id === normalized) ?? null;
    },

    async pause(taskId: string): Promise<void> {
      const media = findMediaTask(taskId);
      if (media) {
        const ok = await media.downloader.pause(media.task.id);
        if (!ok) {
          throw new BridgeError('protocol', '任务当前无法暂停', 400);
        }
        return;
      }
      return runAction(taskId, (client, gid) => client.pauseTask({ gid }));
    },

    async resume(taskId: string): Promise<void> {
      const media = findMediaTask(taskId);
      if (media) {
        const ok = await media.downloader.resume(media.task.id);
        if (!ok) {
          throw new BridgeError('protocol', '任务当前无法恢复', 400);
        }
        return;
      }
      return runAction(taskId, (client, gid) => client.resumeTask({ gid }));
    },

    async remove(taskId: string): Promise<void> {
      const media = findMediaTask(taskId);
      if (media) {
        media.downloader.cancel(media.task.id);
        return;
      }
      const client = requireClient();
      const gid = assertTaskId(taskId);
      try {
        const result = client.removeTask({ gid });
        if (result) {
          await result;
        }
        return;
      } catch (error) {
        try {
          const result = client.removeTaskResult(gid);
          if (result) {
            await result;
          }
          return;
        } catch {
          throw new BridgeError(
            'protocol',
            error instanceof Error ? error.message : '任务删除失败',
            400,
          );
        }
      }
    },
  };
};
