import { BridgeError } from './errors';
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
  const { getClient } = options;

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
      const client = getClient();
      if (!client) {
        return { tasks: [] };
      }
      const [active, waiting, stopped] = await Promise.all([
        readList(client.fetchActiveTaskList({})),
        readList(
          client.fetchWaitingTaskList({ offset: 0, num: FETCH_PAGE_SIZE }),
        ),
        readList(
          client.fetchStoppedTaskList({ offset: 0, num: FETCH_PAGE_SIZE }),
        ),
      ]);
      const wanted =
        status && status !== 'all' ? status : '';
      const tasks = [...active, ...waiting, ...stopped]
        .map(toSummary)
        .filter((task): task is BridgeTaskSummary => task !== undefined)
        .filter((task) => !wanted || task.status === wanted)
        .slice(0, MAX_TASKS);
      return { tasks };
    },

    pause(taskId: string): Promise<void> {
      return runAction(taskId, (client, gid) => client.pauseTask({ gid }));
    },

    resume(taskId: string): Promise<void> {
      return runAction(taskId, (client, gid) => client.resumeTask({ gid }));
    },

    async remove(taskId: string): Promise<void> {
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
