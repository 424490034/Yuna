import { Aria2RpcError, type Aria2RpcClient } from '../aria2RpcClient';
import type { Aria2TaskRaw } from '../taskMapper';
import type { StorageEngineClient } from './types';

/** 任务状态轮询间隔（毫秒） */
const IDLE_INTERVAL_MS = 150;

/** 任务状态轮询次数 */
const IDLE_MAX_ATTEMPTS = 40;

/** 任务校验轮询间隔（毫秒） */
const VERIFY_INTERVAL_MS = 200;

/** 任务校验轮询次数 */
const VERIFY_MAX_ATTEMPTS = 100;

/** 存储操作读取的字段 */
export const STORAGE_TASK_KEYS = [
  'gid',
  'status',
  'dir',
  'files',
  'infoHash',
  'bittorrent',
  'completedLength',
  'totalLength',
  'errorCode',
  'errorMessage',
];

/**
 * 判断错误是否为任务不存在
 * @param error 原始异常
 * @returns 是否不存在
 */
export const isMissingTaskError = (error: unknown): boolean => {
  if (!(error instanceof Aria2RpcError)) {
    return false;
  }
  return /not found|not exist|不存在/i.test(error.message);
};

/**
 * 创建基于 aria2 RPC 的存储引擎适配
 * 仅暴露存储操作所需能力，不依赖桌面端模块
 * @param rpc aria2 RPC 客户端
 * @returns 存储引擎适配
 */
export const createAria2StorageEngine = (
  rpc: Aria2RpcClient,
): StorageEngineClient => ({
  getTask(gid: string, keys?: string[]): Promise<Aria2TaskRaw> {
    return rpc.tellStatus(gid, keys);
  },
  getOptions(gid: string): Promise<Record<string, string>> {
    return rpc.getOption(gid);
  },
  listActive(): Promise<Aria2TaskRaw[]> {
    return rpc.tellActive(['gid', 'infoHash', 'dir', 'files']);
  },
  listWaiting(): Promise<Aria2TaskRaw[]> {
    return rpc.tellWaiting(0, 10000, ['gid', 'infoHash', 'dir', 'files']);
  },
  async pause(gid: string): Promise<void> {
    await rpc.forcePause(gid);
  },
  async resume(gid: string): Promise<void> {
    await rpc.unpause(gid);
  },
  async remove(gid: string): Promise<void> {
    await rpc.remove(gid);
  },
  async forceRemove(gid: string): Promise<void> {
    await rpc.forceRemove(gid);
  },
  async removeResult(gid: string): Promise<void> {
    await rpc.removeDownloadResult(gid);
  },
  addTorrent(
    torrent: string,
    options: Record<string, string>,
  ): Promise<string> {
    return rpc.addTorrent(torrent, [], options);
  },
});

/**
 * 等待指定时间
 * @param ms 毫秒
 * @returns 等待 Promise
 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * 抛出取消错误
 * @param signal 取消信号
 */
const throwIfAborted = (signal?: AbortSignal): void => {
  if (!signal?.aborted) {
    return;
  }
  const reason: unknown = signal.reason;
  throw reason instanceof Error ? reason : new Error('操作已取消');
};

/**
 * 判断任务是否存在
 * @param engine 引擎适配
 * @param gid 任务 GID
 * @returns 是否存在
 */
export const taskExists = async (
  engine: StorageEngineClient,
  gid: string,
): Promise<boolean> => {
  try {
    const task = await engine.getTask(gid, ['gid']);
    return Boolean(task?.gid);
  } catch {
    return false;
  }
};

/**
 * 等待任务离开活动状态
 * @param engine 引擎适配
 * @param gid 任务 GID
 * @param signal 取消信号
 */
export const waitForTaskIdle = async (
  engine: StorageEngineClient,
  gid: string,
  signal?: AbortSignal,
): Promise<void> => {
  for (let attempt = 0; attempt < IDLE_MAX_ATTEMPTS; attempt += 1) {
    throwIfAborted(signal);
    const task = await engine.getTask(gid, ['status']);
    if (!task || task.status !== 'active') {
      return;
    }
    await delay(IDLE_INTERVAL_MS);
  }
  throw new Error('任务停止超时');
};

/**
 * 等待任务完成完整性校验
 * @param params 校验参数
 */
export const waitForTaskVerified = async (params: {
  /** 引擎适配 */
  engine: StorageEngineClient;
  /** 任务 GID */
  gid: string;
  /** 期望完成字节数 */
  expectedLength: number;
  /** 取消信号 */
  signal?: AbortSignal;
}): Promise<void> => {
  for (let attempt = 0; attempt < VERIFY_MAX_ATTEMPTS; attempt += 1) {
    throwIfAborted(params.signal);
    const task = await params.engine.getTask(params.gid, [
      'status',
      'completedLength',
      'totalLength',
      'errorCode',
      'errorMessage',
    ]);
    if (!task) {
      throw new Error('新任务已不存在');
    }
    if (task.status === 'error' || task.status === 'removed') {
      throw new Error(task.errorMessage || '新任务校验失败');
    }
    const completed = Number(task.completedLength ?? 0);
    const total = Number(task.totalLength ?? 0);
    if (completed >= params.expectedLength || (total > 0 && completed >= total)) {
      return;
    }
    await delay(VERIFY_INTERVAL_MS);
  }
  throw new Error('等待任务校验超时');
};

/**
 * 移除任意状态的任务
 * @param engine 引擎适配
 * @param gid 任务 GID
 * @param status 任务状态
 */
export const removeTaskAnyState = async (
  engine: StorageEngineClient,
  gid: string,
  status: string,
): Promise<void> => {
  if (status === 'complete' || status === 'error' || status === 'removed') {
    try {
      await engine.removeResult(gid);
      return;
    } catch {
      // 结果已被清理时继续尝试强制移除
    }
  }
  try {
    await engine.remove(gid);
  } catch {
    await engine.forceRemove(gid);
  }
  try {
    await engine.removeResult(gid);
  } catch {
    // 结果已被清理时忽略
  }
};
