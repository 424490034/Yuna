import path from 'node:path';
import { BridgeError } from './errors';
import type {
  MediaDownloadStatus,
  MediaDownloadTask,
  MediaDownloader,
} from './mediaDownloadTypes';
import type {
  BridgeTaskListResult,
  BridgeTaskStatus,
  BridgeTaskSummary,
} from './types';

/** Maximum tasks returned in one list request */
const MAX_TASKS = 100;

/** Maximum tasks fetched from each aria2 queue */
const FETCH_PAGE_SIZE = 200;

/** Minimal aria2 task shape used by the bridge */
interface Aria2TaskRecord {
  /** Task identifier */
  gid?: unknown;
  /** Raw status */
  status?: unknown;
  /** Total bytes */
  totalLength?: unknown;
  /** Completed bytes */
  completedLength?: unknown;
  /** Download speed */
  downloadSpeed?: unknown;
  /** Output directory */
  dir?: unknown;
  /** Files */
  files?: unknown;
  /** BitTorrent metadata */
  bittorrent?: unknown;
}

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

/** Convert unknown to finite non-negative number */
const toNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/** Convert aria2 status to bridge status */
const normalizeStatus = (value: unknown): BridgeTaskStatus => {
  switch (value) {
    case 'active':
      return 'downloading';
    case 'waiting':
      return 'queued';
    case 'paused':
      return 'paused';
    case 'complete':
      return 'completed';
    case 'error':
      return 'failed';
    case 'removed':
      return 'removed';
    default:
      return 'failed';
  }
};

/** Read nested object */
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** Resolve display name */
const resolveName = (task: Aria2TaskRecord): string => {
  const torrent = asRecord(task.bittorrent);
  const info = torrent ? asRecord(torrent.info) : undefined;
  const torrentName = typeof info?.name === 'string' ? info.name.trim() : '';
  if (torrentName) {
    return torrentName;
  }
  if (Array.isArray(task.files)) {
    const first = asRecord(task.files[0]);
    const filePath = typeof first?.path === 'string' ? first.path : '';
    const segments = filePath.split(/[\\/]/);
    const name = segments[segments.length - 1] ?? '';
    if (name) {
      return name;
    }
  }
  return typeof task.gid === 'string' ? task.gid : 'download';
};

/** Convert aria2 record to bridge summary */
const toSummary = (value: unknown): BridgeTaskSummary | undefined => {
  const task = asRecord(value) as Aria2TaskRecord | undefined;
  const id = typeof task?.gid === 'string' ? task.gid : '';
  if (!task || !id) {
    return undefined;
  }
  const bytesDone = toNumber(task.completedLength);
  const bytesTotal = toNumber(task.totalLength);
  return {
    id,
    name: resolveName(task),
    status: normalizeStatus(task.status),
    bytesDone,
    bytesTotal,
    speedBps: toNumber(task.downloadSpeed),
    progress:
      bytesTotal > 0 ? Math.min(1, Math.max(0, bytesDone / bytesTotal)) : 0,
    dir: typeof task.dir === 'string' ? task.dir : '',
  };
};

/** 媒体速率单位换算 */
const SPEED_UNITS: Record<string, number> = {
  B: 1,
  KB: 1024,
  MB: 1024 * 1024,
  GB: 1024 * 1024 * 1024,
};

/**
 * 解析媒体速率文本
 * @param value 速率文本
 * @returns 每秒字节数
 */
const parseMediaSpeed = (value: string): number => {
  const match = /([\d.]+)\s*(B|KB|MB|GB)\/s/i.exec(value);
  if (!match) {
    return 0;
  }
  const amount = Number(match[1]);
  const factor = SPEED_UNITS[match[2].toUpperCase()] ?? 0;
  return Number.isFinite(amount) && amount > 0
    ? Math.round(amount * factor)
    : 0;
};

/**
 * 转换媒体任务状态
 * @param status 媒体状态
 * @returns 桥接状态
 */
const normalizeMediaStatus = (
  status: MediaDownloadStatus,
): BridgeTaskStatus => {
  switch (status) {
    case 'queued':
      return 'queued';
    case 'downloading':
      return 'downloading';
    case 'paused':
      return 'paused';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'removed';
    default:
      return 'failed';
  }
};

/**
 * 转换媒体任务为桥接摘要
 * @param task 媒体任务
 * @returns 桥接摘要
 */
const toMediaSummary = (task: MediaDownloadTask): BridgeTaskSummary => {
  const percent = task.progressPercent;
  const progress =
    task.status === 'completed'
      ? 1
      : typeof percent === 'number' && Number.isFinite(percent)
        ? Math.min(1, Math.max(0, percent / 100))
        : 0;
  return {
    id: task.id,
    name: task.filename || task.id,
    status: normalizeMediaStatus(task.status),
    bytesDone: toNumber(task.downloadedBytes),
    bytesTotal: 0,
    speedBps: parseMediaSpeed(task.speed),
    progress,
    dir: path.dirname(task.outputPath),
  };
};

/** Validate task identifier */
const assertTaskId = (taskId: string): string => {
  const normalized = taskId.trim();
  if (!/^[0-9a-fA-F]{1,64}$/.test(normalized)) {
    throw new BridgeError('protocol', '任务标识不合法', 400);
  }
  return normalized;
};

/** Ensure list result is an array */
const readList = async (
  result: Promise<unknown> | undefined,
): Promise<unknown[]> => {
  if (!result) {
    return [];
  }
  const list = await result;
  return Array.isArray(list) ? list : [];
};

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

  return {
    async list(status?: string): Promise<BridgeTaskListResult> {
      const wanted = status && status !== 'all' ? status : '';
      const mediaSummaries = (getMediaDownloader?.()?.list() ?? []).map(
        toMediaSummary,
      );
      const client = getClient();
      let aria2Summaries: BridgeTaskSummary[] = [];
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
        aria2Summaries = [...active, ...waiting, ...stopped]
          .map(toSummary)
          .filter((task): task is BridgeTaskSummary => task !== undefined);
      }
      const seen = new Set<string>();
      const tasks = [...mediaSummaries, ...aria2Summaries]
        .filter((task) => {
          if (seen.has(task.id)) {
            return false;
          }
          seen.add(task.id);
          return true;
        })
        .filter((task) => !wanted || task.status === wanted)
        .slice(0, MAX_TASKS);
      return { tasks };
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
