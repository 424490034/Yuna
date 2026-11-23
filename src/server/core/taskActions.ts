import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './errors';
import { isPathInside } from './directoryPolicy';
import {
  DEFAULT_FILE_DELETION_POLICY,
  assertFileDeletionPolicy,
  deleteTaskFiles,
  type FileDeletionPolicy,
} from './fileDeletion';
import type { Aria2RpcClient } from './aria2RpcClient';
import type { Aria2TaskRaw } from './taskMapper';
import type { TorrentCache } from './torrentAdd';
import type {
  BatchTaskResult,
  DeleteFilesInput,
  DeleteFilesItemResult,
  DeleteFilesResult,
  DirectoryPolicy,
  MoveTasksInput,
  MoveTasksResult,
  ReAddMode,
  ReAddTaskBatchResult,
  ReAddTaskItemResult,
  ReAddTasksInput,
  StopSeedingBatchResult,
  StopSeedingItemResult,
  TaskActionResult,
} from './types';
import {
  buildReAddOptions,
  checkReAddMode,
  collectReAddUris,
  collectTaskTargetPaths,
  isBtTask,
} from '../../main/utils/aria2/utils/btTask';
import { getTaskOperationGate } from './taskOperationGate';
import {
  isTaskNotFoundError,
  pauseTaskIdempotently,
  resumeTaskIdempotently,
} from './taskControl';

/** 单次批量处理上限 */
const MAX_BATCH_SIZE = 500;

/** 等待队列查询上限 */
const MAX_QUEUE_SIZE = 10000;

/** 任务操作依赖 */
export interface TaskActionDeps {
  /** aria2 RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 目录策略 */
  policy: DirectoryPolicy;
  /** 种子缓存 */
  torrentCache: TorrentCache;
  /** 删除历史记录 */
  removeHistory?: (gid: string) => Promise<void>;
  /** 任务文件删除策略 */
  deletion?: FileDeletionPolicy;
}

/** 重加任务依赖 */
export interface ReAddTaskDeps {
  /** aria2 RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 种子缓存 */
  torrentCache: TorrentCache;
  /** 删除历史记录 */
  removeHistory?: (gid: string) => Promise<void>;
}

/**
 * 判断错误是否为任务不存在
 * @param error 原始异常
 * @returns 是否不存在
 */
const isTaskNotFound = (error: unknown): boolean =>
  isTaskNotFoundError(error);

/**
 * 提取错误消息
 * @param error 原始异常
 * @param fallback 兜底消息
 * @returns 可读消息
 */
const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error ? error.message || fallback : fallback;

/**
 * 将选项名转为 aria2 使用的 kebab-case
 * @param key 原始选项名
 * @returns 规范化选项名
 */
const toEngineKey = (key: string): string =>
  key
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase();

/**
 * 将驼峰选项转换为 aria2 引擎选项
 * @param options 原始选项
 * @returns 引擎选项
 */
const toEngineOptions = (
  options: Record<string, string>,
): Record<string, string> => {
  const result: Record<string, string> = {};
  Object.entries(options).forEach(([key, value]) => {
    result[toEngineKey(key)] = value;
  });
  return result;
};

/**
 * 去重并校验批量 GID
 * @param gids 原始 GID 列表
 * @returns 去重后的 GID
 */
const normalizeGids = (gids: readonly string[]): string[] => {
  if (!Array.isArray(gids) || gids.length === 0) {
    throw new HttpError(400, 'INVALID_GID_LIST', '任务 GID 列表不能为空');
  }
  const unique = [...new Set(gids)];
  if (unique.length > MAX_BATCH_SIZE) {
    throw new HttpError(
      400,
      'TOO_MANY_GIDS',
      `单次最多处理 ${MAX_BATCH_SIZE} 个任务`,
    );
  }
  return unique;
};

/**
 * 批量执行任务操作
 * @param gids 任务 GID 列表
 * @param action 单项操作
 * @returns 批量结果
 */
const runBatch = async (
  gids: readonly string[],
  action: (gid: string) => Promise<void>,
): Promise<BatchTaskResult> => {
  const targets = normalizeGids(gids);
  const results: TaskActionResult[] = [];
  for (const gid of targets) {
    try {
      await action(gid);
      results.push({ gid, success: true, error: '' });
    } catch (error) {
      results.push({
        gid,
        success: false,
        error: errorMessage(error, '任务操作失败'),
      });
    }
  }
  const successCount = results.filter((item) => item.success).length;
  return {
    results,
    totalCount: results.length,
    successCount,
    failedCount: results.length - successCount,
  };
};

/**
 * 从引擎移除任意状态的任务
 * 依次尝试 remove、forceRemove、removeDownloadResult
 * @param rpc RPC 客户端
 * @param gid 任务 GID
 */
const removeTaskAnyState = async (
  rpc: Aria2RpcClient,
  gid: string,
): Promise<void> => {
  const attempts = [
    () => rpc.remove(gid),
    () => rpc.forceRemove(gid),
    () => rpc.removeDownloadResult(gid),
  ];
  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      await attempt();
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('移除任务失败');
};

/**
 * 批量暂停任务
 * @param deps 依赖
 * @param gids 任务 GID 列表
 * @returns 批量结果
 */
export const batchPauseTasks = (
  deps: TaskActionDeps,
  gids: readonly string[],
): Promise<BatchTaskResult> =>
  runBatch(gids, (gid) =>
    getTaskOperationGate(deps.rpc).runTask(`task:${gid}`, () =>
      pauseTaskIdempotently(deps.rpc, gid),
    ),
  );

/**
 * 批量恢复任务
 * @param deps 依赖
 * @param gids 任务 GID 列表
 * @returns 批量结果
 */
export const batchResumeTasks = (
  deps: TaskActionDeps,
  gids: readonly string[],
): Promise<BatchTaskResult> =>
  runBatch(gids, (gid) =>
    getTaskOperationGate(deps.rpc).runTask(`task:${gid}`, () =>
      resumeTaskIdempotently(deps.rpc, gid),
    ),
  );

/**
 * 批量删除任务
 * @param deps 依赖
 * @param gids 任务 GID 列表
 * @returns 批量结果
 */
export const batchRemoveTasks = (
  deps: TaskActionDeps,
  gids: readonly string[],
): Promise<BatchTaskResult> =>
  runBatch(gids, (gid) =>
    getTaskOperationGate(deps.rpc).runTask(`task:${gid}`, async () => {
      try {
        await removeTaskAnyState(deps.rpc, gid);
      } catch (error) {
        if (!isTaskNotFound(error)) {
          throw error;
        }
      }
      await deps.removeHistory?.(gid);
    }),
  );

/**
 * 停止做种
 * @param deps 依赖
 * @param gids 任务 GID 列表
 * @returns 逐项结果
 */
export const stopSeedingTasks = async (
  deps: TaskActionDeps,
  gids: readonly string[],
): Promise<StopSeedingBatchResult> => {
  const targets = normalizeGids(gids);
  const results: StopSeedingItemResult[] = [];
  const gate = getTaskOperationGate(deps.rpc);
  for (const gid of targets) {
    try {
      const item = await gate.runTask(
        `task:${gid}`,
        async (): Promise<StopSeedingItemResult> => {
          const task = await deps.rpc.tellStatus(gid, [
            'status',
            'bittorrent',
            'infoHash',
            'seeder',
          ]);
          const isBt =
            Boolean(task.bittorrent) ||
            Boolean(task.infoHash) ||
            task.seeder !== undefined;
          // 仅 BT 任务允许暂停，避免误停活动的 HTTP 下载
          if (!isBt) {
            throw new Error('仅 BT 任务支持停止做种');
          }
          if (task.status === 'active' || task.status === 'waiting') {
            await deps.rpc.forcePause(gid);
            return { gid, success: true, stopped: true, error: '' };
          }
          // 已暂停或已完成的 BT 任务视为幂等成功，避免重复停止报错
          if (task.status === 'paused' || task.status === 'complete') {
            return { gid, success: true, stopped: false, error: '' };
          }
          throw new Error('任务当前状态无法停止做种');
        },
      );
      results.push(item);
    } catch (error) {
      results.push({
        gid,
        success: false,
        stopped: false,
        error: errorMessage(error, '停止做种失败'),
      });
    }
  }
  const successCount = results.filter((item) => item.success).length;
  return {
    results,
    totalCount: results.length,
    successCount,
    failedCount: results.length - successCount,
  };
};

/**
 * 读取等待队列 GID
 * @param rpc RPC 客户端
 * @returns 等待队列
 */
const fetchWaitingQueue = async (rpc: Aria2RpcClient): Promise<string[]> => {
  const list = await rpc.tellWaiting(0, MAX_QUEUE_SIZE, ['gid']);
  if (!Array.isArray(list)) {
    return [];
  }
  return list
    .map((item) => item.gid)
    .filter((gid): gid is string => typeof gid === 'string' && gid.length > 0);
};

/**
 * 计算移动后的目标下标
 * @param queue 等待队列
 * @param index 当前下标
 * @param direction 移动方向
 * @param selected 本批次选中任务
 * @returns 目标下标
 */
const resolveMoveDestination = (
  queue: readonly string[],
  index: number,
  direction: MoveTasksInput['direction'],
  selected: ReadonlySet<string>,
): number => {
  const shift = direction === 'up' || direction === 'top' ? -1 : 1;
  const toEdge = direction === 'top' || direction === 'bottom';
  if (!toEdge) {
    return index + shift;
  }
  let destination = index;
  while (
    queue[destination + shift] &&
    !selected.has(queue[destination + shift])
  ) {
    destination += shift;
  }
  return destination;
};

/**
 * 批量移动等待队列任务
 * 队列顺序变化只与其他队列顺序操作串行，不阻塞单任务操作
 * @param deps 依赖
 * @param input 移动参数
 * @returns 移动结果
 */
export const moveTasks = (
  deps: TaskActionDeps,
  input: MoveTasksInput,
): Promise<MoveTasksResult> =>
  getTaskOperationGate(deps.rpc).runQueueOrder(() =>
    moveBatch(deps, input),
  );

/**
 * 执行单批次移动
 * @param deps 依赖
 * @param input 移动参数
 * @returns 移动结果
 */
const moveBatch = async (
  deps: TaskActionDeps,
  input: MoveTasksInput,
): Promise<MoveTasksResult> => {
  const targets = normalizeGids(input.gids);
  if (!['up', 'down', 'top', 'bottom'].includes(input.direction)) {
    throw new HttpError(400, 'INVALID_DIRECTION', '不支持的移动方向');
  }
  const result: MoveTasksResult = { moved: [], unchanged: [], failed: [] };
  const initialQueue = await fetchWaitingQueue(deps.rpc);
  const positions = new Map(initialQueue.map((gid, index) => [gid, index]));
  const selected = new Set(targets);
  const candidates: Array<{ gid: string; index: number }> = [];

  targets.forEach((gid) => {
    const index = positions.get(gid);
    if (index === undefined) {
      result.failed.push({ gid, reason: 'not-waiting' });
      return;
    }
    candidates.push({ gid, index });
  });

  const shift = input.direction === 'up' || input.direction === 'top' ? -1 : 1;
  candidates.sort((left, right) => (left.index - right.index) * -shift);

  for (const candidate of candidates) {
    try {
      const queue = await fetchWaitingQueue(deps.rpc);
      const index = queue.indexOf(candidate.gid);
      if (index < 0) {
        result.failed.push({ gid: candidate.gid, reason: 'not-waiting' });
        continue;
      }
      const destination = resolveMoveDestination(
        queue,
        index,
        input.direction,
        selected,
      );
      if (
        destination === index ||
        !queue[destination] ||
        selected.has(queue[destination])
      ) {
        result.unchanged.push(candidate.gid);
        continue;
      }
      const toEdge =
        input.direction === 'top' || input.direction === 'bottom';
      const position = await deps.rpc.changePosition(
        candidate.gid,
        toEdge ? destination : shift,
        toEdge ? 'POS_SET' : 'POS_CUR',
      );
      if (position === index) {
        result.unchanged.push(candidate.gid);
      } else {
        result.moved.push(candidate.gid);
      }
    } catch {
      result.failed.push({
        gid: candidate.gid,
        reason: 'engine-rejected',
      });
    }
  }
  return result;
};

/**
 * 重新添加单个任务
 * @param deps 依赖
 * @param gid 原任务 GID
 * @param mode 重加模式
 * @param overwrite 是否允许覆盖
 * @returns 新任务结果
 */
const reAddOne = async (
  deps: ReAddTaskDeps,
  gid: string,
  mode: ReAddMode,
  overwrite: boolean | undefined,
): Promise<ReAddTaskItemResult> => {
  const task: Aria2TaskRaw = await deps.rpc.tellStatus(gid, [
    'status',
    'dir',
    'infoHash',
    'files',
    'bittorrent',
    'errorCode',
    'errorMessage',
  ]);
  const files = (task.files ?? []).map((file) => ({
    path: file.path ?? '',
    uris: file.uris,
  }));
  const isBt = isBtTask(task);
  checkReAddMode({ mode, status: task.status ?? '', isBt });

  if (mode === 'redownload' && overwrite !== true) {
    const existing = collectTaskTargetPaths({
      dir: task.dir ?? '',
      files,
    }).filter((target) => existsSync(target));
    if (existing.length > 0) {
      throw new Error(`目标文件已存在，需确认覆盖后重新下载：${existing[0]}`);
    }
  }

  const originalOptions = await deps.rpc
    .getOption(gid)
    .catch(() => ({} as Record<string, string>));
  const options = toEngineOptions(
    buildReAddOptions({ mode, originalOptions, overwrite }),
  );
  if (task.dir) {
    options.dir = task.dir;
  }

  const infoHash = (task.infoHash ?? '').toLowerCase();
  const torrent = infoHash ? deps.torrentCache.find(infoHash) : null;
  let newGid = '';
  let source: ReAddTaskItemResult['source'];

  if (torrent) {
    newGid = await deps.rpc.addTorrent(torrent, [], options);
    source = 'torrent';
  } else {
    let taskUris: Array<{ uri?: string }> = [];
    try {
      taskUris = (await deps.rpc.getUris(gid)) ?? [];
    } catch {
      taskUris = [];
    }
    const uris = collectReAddUris(taskUris, files);
    if (uris.length === 0) {
      throw new Error(
        isBt
          ? '缺少种子元数据，无法重新添加任务'
          : '未找到可用的下载链接，无法重新添加任务',
      );
    }
    newGid = await deps.rpc.addUri(uris, options);
    source = 'uri';
  }

  if (!newGid) {
    throw new Error('重新添加任务未返回有效 GID');
  }
  try {
    await removeTaskAnyState(deps.rpc, gid);
  } catch {
    // 旧任务移除失败不影响新任务返回
  }
  await deps.removeHistory?.(gid);
  return { gid, success: true, newGid, source };
};

/**
 * 批量重新添加任务
 * @param deps 依赖
 * @param input 重加参数
 * @returns 批量结果
 */
export const reAddTasks = async (
  deps: ReAddTaskDeps,
  input: ReAddTasksInput,
): Promise<ReAddTaskBatchResult> => {
  const targets = normalizeGids(input.gids);
  if (!['retry', 'redownload', 'reseed'].includes(input.mode)) {
    throw new HttpError(400, 'INVALID_RE_ADD_MODE', '不支持的任务重加模式');
  }
  const results: ReAddTaskItemResult[] = [];
  const gate = getTaskOperationGate(deps.rpc);
  for (const gid of targets) {
    try {
      results.push(
        await gate.runTask(`task:${gid}`, () =>
          reAddOne(deps, gid, input.mode, input.overwrite),
        ),
      );
    } catch (error) {
      results.push({
        gid,
        success: false,
        error: errorMessage(error, '重新添加任务失败'),
      });
    }
  }
  const successCount = results.filter((item) => item.success).length;
  return {
    results,
    totalCount: results.length,
    successCount,
    failedCount: results.length - successCount,
  };
};

/**
 * 解析并校验任务目录真实路径位于允许范围内
 * @param policy 目录策略
 * @param dir 任务目录
 * @returns 任务目录真实路径
 */
const resolveAllowedTaskDir = async (
  policy: DirectoryPolicy,
  dir: string,
): Promise<string> => {
  if (!dir || !path.isAbsolute(dir)) {
    throw new Error('任务目录无效，已跳过文件删除');
  }
  let realDir: string;
  try {
    realDir = await realpath(dir);
  } catch {
    throw new Error('任务目录不存在，已跳过文件删除');
  }
  const allowedRoots = await Promise.all(
    policy.allowedDirs.map(async (root) => {
      try {
        return await realpath(root);
      } catch {
        return path.resolve(root);
      }
    }),
  );
  if (!allowedRoots.some((root) => isPathInside(root, realDir))) {
    throw new Error(`任务目录不在允许范围内：${dir}`);
  }
  return realDir;
};

/**
 * 批量删除任务，可选同时删除本地文件
 * @param deps 依赖
 * @param input 删除参数
 * @returns 批量结果
 */
export const deleteFiles = async (
  deps: TaskActionDeps,
  input: DeleteFilesInput,
): Promise<DeleteFilesResult> => {
  const targets = normalizeGids(input.gids);
  const shouldDeleteFiles = input.deleteFiles !== false;
  const deletion = deps.deletion ?? DEFAULT_FILE_DELETION_POLICY;
  const actionLabel = deletion.mode === 'trash' ? '移入回收站' : '删除';
  const results: DeleteFilesItemResult[] = [];
  let deletedFileCount = 0;
  const gate = getTaskOperationGate(deps.rpc);

  for (const gid of targets) {
    try {
      const item = await gate.runTask(
        `task:${gid}`,
        async (): Promise<DeleteFilesItemResult> => {
          const task = await deps.rpc.tellStatus(gid, [
            'status',
            'dir',
            'files',
          ]);
          const dir = task.dir ?? '';
          const filePaths = shouldDeleteFiles
            ? (task.files ?? [])
                .map((file) => file.path ?? '')
                .filter((file) => file.length > 0)
            : [];

          // 先校验目录安全，避免移除任务后才发现无法删除文件
          const realDir = shouldDeleteFiles
            ? await resolveAllowedTaskDir(deps.policy, dir)
            : '';
          if (shouldDeleteFiles) {
            assertFileDeletionPolicy(deletion);
          }

          await removeTaskAnyState(deps.rpc, gid);
          await deps.removeHistory?.(gid);

          let deletedFiles = 0;
          if (shouldDeleteFiles) {
            const fileResult = await deleteTaskFiles({
              root: realDir,
              filePaths,
              policy: deletion,
              gid,
            });
            deletedFiles = fileResult.removed;
            deletedFileCount += deletedFiles;
            if (fileResult.failed > 0) {
              return {
                gid,
                success: false,
                deletedFiles,
                error: `任务已移除，但 ${fileResult.failed} 个文件${actionLabel}失败：${fileResult.error}`,
              };
            }
          }
          return { gid, success: true, deletedFiles, error: '' };
        },
      );
      results.push(item);
    } catch (error) {
      results.push({
        gid,
        success: false,
        deletedFiles: 0,
        error: errorMessage(error, '删除任务失败'),
      });
    }
  }

  const successCount = results.filter((item) => item.success).length;
  return {
    results,
    totalCount: results.length,
    successCount,
    failedCount: results.length - successCount,
    deletedFileCount,
  };
};
