import { relative, resolve, sep } from 'node:path';
import type EngineClient from '../core/EngineClient';
import type {
  BtStorageJournalRecord,
  BtStoragePlan,
} from '../types/btStorage';
import { formatOptionsForEngine } from './index';

/** 存储操作使用的引擎客户端能力 */
export type BtStorageEngineClient = Pick<
  EngineClient,
  | 'fetchTaskItem'
  | 'getOption'
  | 'fetchDownloadingTaskList'
  | 'forcePauseTask'
  | 'removeTask'
  | 'forceRemoveTask'
  | 'removeTaskResult'
  | 'addTorrent'
  | 'resumeTask'
>;

/** 存储操作任务信息 */
export interface BtStorageTaskInfo {
  /** 任务 GID */
  gid: string;
  /** 任务状态 */
  status: string;
  /** 任务目录 */
  dir: string;
  /** 文件列表 */
  files: Array<{ path: string; selected?: string | boolean }>;
  /** 种子 info hash */
  infoHash?: string;
  /** BT 元信息 */
  bittorrent?: { info?: { name?: string } };
  /** 已完成字节 */
  completedLength?: string;
  /** 总字节 */
  totalLength?: string;
}

/** 任务参与冲突检查的最小结构 */
interface BtStorageTaskOwner {
  /** 任务 GID */
  gid?: string;
  /** 种子 info hash */
  infoHash?: string;
  /** 任务目录 */
  dir?: string;
  /** 文件列表 */
  files?: Array<{ path?: string }>;
}

/** 等待间隔 */
const WAIT_INTERVAL = 150;

/** 等待次数 */
const WAIT_COUNT = 40;

/** 归一化路径用于比较 */
export const normalizeStoragePath = (value: string): string => {
  const target = resolve(value);
  return process.platform === 'win32' ? target.toLowerCase() : target;
};

/** 判断路径是否相同 */
export const isSameStoragePath = (left: string, right: string): boolean =>
  normalizeStoragePath(left) === normalizeStoragePath(right);

/** 判断子路径是否位于父路径内 */
export const isStoragePathInside = (parent: string, child: string): boolean => {
  const base = normalizeStoragePath(parent);
  const target = normalizeStoragePath(child);
  if (base === target) {
    return true;
  }
  return target.startsWith(base.endsWith(sep) ? base : `${base}${sep}`);
};

/** 等待指定时间 */
const wait = (ms: number): Promise<void> =>
  new Promise((resolveWait) => {
    setTimeout(resolveWait, ms);
  });

/** 读取任务信息 */
export const readBtStorageTask = async (
  client: BtStorageEngineClient,
  gid: string,
): Promise<BtStorageTaskInfo> => {
  const raw = (await client.fetchTaskItem({
    gid,
    keys: [
      'gid',
      'status',
      'dir',
      'files',
      'infoHash',
      'bittorrent',
      'completedLength',
      'totalLength',
    ],
  })) as Partial<BtStorageTaskInfo> | undefined;
  if (!raw) {
    throw new Error('未找到任务');
  }
  return {
    gid: raw.gid ?? gid,
    status: raw.status ?? '',
    dir: raw.dir ?? '',
    files: Array.isArray(raw.files) ? raw.files : [],
    infoHash: raw.infoHash,
    bittorrent: raw.bittorrent,
    completedLength: raw.completedLength,
    totalLength: raw.totalLength,
  };
};

/** 读取任务原始选项 */
export const readBtStorageOptions = async (
  client: BtStorageEngineClient,
  gid: string,
): Promise<Record<string, string>> => {
  try {
    const raw = (await client.getOption({ gid })) as
      | Record<string, unknown>
      | undefined;
    return formatOptionsForEngine(raw ?? {});
  } catch {
    return {};
  }
};

/** 等待任务离开活动状态 */
export const waitForBtStorageTaskIdle = async (
  client: BtStorageEngineClient,
  gid: string,
): Promise<void> => {
  for (let index = 0; index < WAIT_COUNT; index += 1) {
    const raw = (await client.fetchTaskItem({
      gid,
      keys: ['status'],
    })) as { status?: string } | undefined;
    if (!raw || raw.status !== 'active') {
      return;
    }
    await wait(WAIT_INTERVAL);
  }
  throw new Error('任务停止超时');
};

/** 移除任务或结果 */
export const removeBtStorageTask = async (
  client: BtStorageEngineClient,
  gid: string,
  status: string,
): Promise<void> => {
  if (status === 'complete' || status === 'error' || status === 'removed') {
    try {
      await client.removeTaskResult(gid);
      return;
    } catch {
      // 结果已被清理时继续尝试强制移除
    }
  }
  try {
    await client.removeTask({ gid });
  } catch {
    await client.forceRemoveTask({ gid });
  }
  try {
    await client.removeTaskResult(gid);
  } catch {
    // 结果已被清理时忽略
  }
};

/** 等待任务校验完成 */
export const waitForBtStorageTaskVerified = async (params: {
  /** 引擎客户端 */
  client: BtStorageEngineClient;
  /** 任务 GID */
  gid: string;
  /** 期望完成字节 */
  expectedLength: number;
  /** 取消信号 */
  signal?: AbortSignal;
}): Promise<void> => {
  for (let index = 0; index < 100; index += 1) {
    if (params.signal?.aborted) {
      throw new Error('操作已取消');
    }
    const raw = (await params.client.fetchTaskItem({
      gid: params.gid,
      keys: [
        'status',
        'completedLength',
        'totalLength',
        'errorCode',
        'errorMessage',
      ],
    })) as
      | {
          status?: string;
          completedLength?: string;
          totalLength?: string;
          errorCode?: string;
          errorMessage?: string;
        }
      | undefined;
    if (!raw) {
      throw new Error('新任务已不存在');
    }
    if (raw.status === 'error' || raw.status === 'removed') {
      throw new Error(raw.errorMessage || '新任务校验失败');
    }
    const completed = Number(raw.completedLength ?? 0);
    const total = Number(raw.totalLength ?? 0);
    if (
      completed >= params.expectedLength ||
      (total > 0 && completed >= total)
    ) {
      return;
    }
    await wait(200);
  }
  throw new Error('等待任务校验超时');
};

/** 恢复任务 */
export const resumeBtStorageTask = async (
  client: BtStorageEngineClient,
  gid: string,
): Promise<boolean> => {
  try {
    await client.resumeTask({ gid });
    return true;
  } catch {
    return false;
  }
};

/** 清理任务选项中的旧路径字段 */
const stripRebindOptions = (
  taskOptions: Record<string, string>,
): Record<string, string> => {
  const options = { ...taskOptions };
  delete options.gid;
  delete options.dir;
  delete options.pause;
  delete options.out;
  delete options['index-out'];
  delete options['check-integrity'];
  delete options['allow-overwrite'];
  delete options['auto-file-renaming'];
  return options;
};

/** 构建目标路径映射 */
const buildIndexOut = (
  parentDir: string,
  files: Array<{ source: string; target: string; padding: boolean }>,
  useTarget: boolean,
): string =>
  files
    .map((file, index) => {
      const pathValue = useTarget ? file.target : file.source;
      return `${index + 1}=${relative(parentDir, pathValue)}`;
    })
    .join('\n');

/** 构建重新绑定选项 */
export const buildBtStorageRebindOptions = (params: {
  /** 存储计划 */
  plan: BtStoragePlan;
  /** 原任务选项 */
  taskOptions: Record<string, string>;
  /** 是否暂停 */
  pause: boolean;
}): Record<string, string> => {
  const options = stripRebindOptions(params.taskOptions);
  options.dir = params.plan.targetDir;
  options.pause = params.pause ? 'true' : 'false';
  options['allow-overwrite'] = 'false';
  options['auto-file-renaming'] = 'false';
  options['check-integrity'] = 'true';
  options['index-out'] = buildIndexOut(
    params.plan.targetDir,
    params.plan.files,
    true,
  );
  return options;
};

/** 构建源位置恢复选项 */
export const buildBtStorageRestoreOptions = (
  record: BtStorageJournalRecord,
): Record<string, string> => {
  const options = stripRebindOptions(record.taskOptions);
  options.dir = record.sourceDir;
  options.pause = record.resume ? 'false' : 'true';
  options['allow-overwrite'] = 'false';
  options['auto-file-renaming'] = 'false';
  options['check-integrity'] = 'true';
  options['index-out'] = buildIndexOut(
    record.sourceDir,
    record.files,
    false,
  );
  return options;
};

/** 断言目标未被其他任务占用 */
export const assertNoBtStorageConflict = async (params: {
  /** 引擎客户端 */
  client: BtStorageEngineClient;
  /** 当前任务 GID */
  gid: string;
  /** 存储计划 */
  plan: BtStoragePlan;
  /** 种子 info hash */
  infoHash: string;
}): Promise<void> => {
  if (params.plan.mode === 'recheck') {
    return;
  }
  const raw = (await params.client.fetchDownloadingTaskList({
    num: 5000,
    keys: ['gid', 'infoHash', 'dir', 'files'],
  })) as unknown;
  const tasks = Array.isArray(raw) ? (raw as BtStorageTaskOwner[]) : [];
  const targetRoot = params.plan.targetRoot;
  for (const task of tasks) {
    if (!task.gid || task.gid === params.gid) {
      continue;
    }
    if (
      task.infoHash &&
      task.infoHash.toLowerCase() === params.infoHash.toLowerCase()
    ) {
      throw new Error('已有相同种子的活动任务');
    }
    for (const file of task.files ?? []) {
      if (!file.path) {
        continue;
      }
      if (
        isStoragePathInside(targetRoot, file.path) ||
        isStoragePathInside(file.path, targetRoot)
      ) {
        throw new Error('目标路径已被其他任务占用');
      }
    }
  }
};

/** 恢复旧任务到源位置 */
export const restoreBtStorageTask = async (params: {
  /** 引擎客户端 */
  client: BtStorageEngineClient;
  /** 种子字节 */
  torrent: Buffer;
  /** journal 记录 */
  record: BtStorageJournalRecord;
}): Promise<boolean> => {
  try {
    await params.client.addTorrent({
      torrent: params.torrent.toString('base64'),
      options: buildBtStorageRestoreOptions(params.record),
    });
    return true;
  } catch {
    return false;
  }
};


