import { HttpError } from '../errors';
import type { Aria2TaskRaw } from '../taskMapper';
import type { DirectoryPolicy } from '../types';
import { isMissingTaskError } from './engine';
import {
  assertNoStorageConflict,
  assertStorageStatus,
  assertStorageTarget,
  buildStoragePlan,
  resolveStorageTarget,
  type PreparedStoragePlan,
} from './plan';
import type {
  BtStorageMode,
  BtStoragePlan,
  StartStorageInput,
  StorageEngineClient,
} from './types';

/** 存储操作预检依赖 */
export interface StoragePreflightDeps {
  /** 引擎适配 */
  engine: StorageEngineClient;
  /** 种子存储 */
  torrentStore: {
    /** 按 info hash 读取种子字节 */
    findBytes(infoHash: string): Buffer | null;
  };
  /** 目录策略 */
  policy: DirectoryPolicy;
}

/** 存储操作上下文 */
export interface StorageContext {
  /** 任务 GID */
  gid: string;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 任务原始信息 */
  task: Aria2TaskRaw;
  /** 种子 info hash */
  infoHash: string;
  /** 种子原始字节 */
  torrent: Buffer;
  /** 存储计划 */
  plan: BtStoragePlan;
  /** 原任务选项 */
  taskOptions: Record<string, string>;
  /** 完成后是否恢复任务 */
  resume: boolean;
}

/**
 * 判断任务是否为 BT 任务
 * @param task 任务原始信息
 * @returns 是否 BT 任务
 */
const isBtTask = (task: Aria2TaskRaw): boolean =>
  Boolean(task.infoHash || task.bittorrent);

/**
 * 读取任务详情并映射不存在错误
 * @param engine 引擎适配
 * @param gid 任务 GID
 * @returns 任务原始信息
 */
const readTask = async (
  engine: StorageEngineClient,
  gid: string,
): Promise<Aria2TaskRaw> => {
  try {
    return await engine.getTask(gid);
  } catch (error) {
    if (isMissingTaskError(error)) {
      throw new HttpError(404, 'TASK_NOT_FOUND', `任务不存在：${gid}`);
    }
    const message = error instanceof Error ? error.message : '读取任务失败';
    throw new HttpError(502, 'ARIA2_TASK_STATUS_FAILED', message);
  }
};

/**
 * 执行存储操作预检
 * 校验任务、状态、种子、目标目录与冲突后返回执行上下文
 * @param deps 预检依赖
 * @param input 开始入参
 * @returns 执行上下文
 */
export const prepareStorageContext = async (
  deps: StoragePreflightDeps,
  input: StartStorageInput,
): Promise<StorageContext> => {
  const task = await readTask(deps.engine, input.gid);
  if (!isBtTask(task)) {
    throw new HttpError(400, 'STORAGE_NOT_BT_TASK', '任务不是 BT 任务');
  }
  const infoHash = (task.infoHash ?? '').toLowerCase();
  if (!infoHash) {
    throw new HttpError(409, 'TORRENT_METADATA_MISSING', '任务缺少 info hash');
  }
  const completedLength = Number(task.completedLength ?? 0);
  const totalLength = Number(task.totalLength ?? 0);
  assertStorageStatus({ status: task.status ?? '', completedLength, totalLength });

  const torrent = deps.torrentStore.findBytes(infoHash);
  if (!torrent) {
    throw new HttpError(
      409,
      'TORRENT_METADATA_MISSING',
      '缺少种子元数据，无法变更存储位置',
    );
  }

  const targetDir =
    input.mode === 'recheck'
      ? undefined
      : await resolveStorageTarget(
          deps.policy,
          input.directory,
          input.mode === 'move',
        );

  const prepared: PreparedStoragePlan = buildStoragePlan({
    torrent,
    taskDir: task.dir ?? '',
    taskFiles: (task.files ?? []).map((file) => ({
      path: file.path ?? '',
      selected: file.selected,
    })),
    status: task.status ?? '',
    completedLength,
    totalLength,
    mode: input.mode,
    targetDir,
    targetName: input.name?.trim() || undefined,
  });
  if (prepared.infoHash.toLowerCase() !== infoHash) {
    throw new HttpError(
      409,
      'TORRENT_METADATA_MISMATCH',
      '种子元数据与任务不匹配',
    );
  }

  const taskOptions = await deps.engine.getOptions(input.gid).catch(() => ({}));
  prepared.plan.taskOptions = taskOptions;

  if (input.mode !== 'recheck') {
    await assertStorageTarget(prepared.plan, input.mode === 'locate');
    await assertNoStorageConflict({
      engine: deps.engine,
      plan: prepared.plan,
      gid: input.gid,
      infoHash,
    });
  }

  const resume =
    input.resume ??
    (task.status === 'active' || task.status === 'waiting');

  return {
    gid: input.gid,
    mode: input.mode,
    task,
    infoHash,
    torrent,
    plan: prepared.plan,
    taskOptions,
    resume,
  };
};
