import { lstat, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../errors';
import {
  ensureDirectory,
  isPathInside,
  normalizeDirectory,
} from '../directoryPolicy';
import {
  buildBtStoragePlan,
  isBtStorageStatusAllowed,
} from '../../../main/utils/aria2/utils/btStoragePlan';
import { parseTorrentMetadata } from '../../../main/utils/aria2/utils/torrent';
import type { DirectoryPolicy } from '../types';
import type {
  BtStorageMode,
  BtStoragePlan,
  StorageEngineClient,
} from './types';

/** 存储计划构建入参 */
export interface BuildStoragePlanInput {
  /** 种子原始字节 */
  torrent: Buffer;
  /** 任务目录 */
  taskDir: string;
  /** 任务文件 */
  taskFiles: Array<{ path: string; selected?: string | boolean }>;
  /** 任务状态 */
  status: string;
  /** 已完成长度 */
  completedLength: number;
  /** 总长度 */
  totalLength: number;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 目标目录 */
  targetDir?: string;
  /** 目标任务名称 */
  targetName?: string;
}

/** 存储计划与种子信息 */
export interface PreparedStoragePlan {
  /** 存储计划 */
  plan: BtStoragePlan;
  /** 种子 info hash */
  infoHash: string;
}

/**
 * 判断路径是否存在
 * @param target 目标路径
 * @returns 是否存在
 */
const pathExists = async (target: string): Promise<boolean> => {
  try {
    await lstat(target);
    return true;
  } catch {
    return false;
  }
};

/**
 * 判断任务状态是否允许存储操作
 * @param input 状态参数
 * @returns 是否允许
 */
export const assertStorageStatus = (input: {
  status: string;
  completedLength: number;
  totalLength: number;
}): void => {
  if (!isBtStorageStatusAllowed(input)) {
    throw new HttpError(
      409,
      'STORAGE_UNSUPPORTED_STATUS',
      '当前任务状态不支持存储操作',
    );
  }
};

/**
 * 解析并校验目标目录
 * @param policy 目录策略
 * @param directory 请求目录
 * @param create 是否创建目录
 * @returns 目标真实目录
 */
export const resolveStorageTarget = async (
  policy: DirectoryPolicy,
  directory: string | undefined,
  create: boolean,
): Promise<string> => {
  if (!directory || !directory.trim()) {
    throw new HttpError(400, 'STORAGE_TARGET_REQUIRED', '缺少目标目录');
  }
  const normalized = normalizeDirectory(policy, directory);
  if (!create) {
    const info = await stat(normalized).catch(() => null);
    if (!info || !info.isDirectory()) {
      throw new HttpError(400, 'STORAGE_TARGET_NOT_FOUND', '目标目录不存在');
    }
  }
  return ensureDirectory(policy, normalized);
};

/**
 * 构建存储计划
 * @param input 计划入参
 * @returns 计划与 info hash
 */
export const buildStoragePlan = (
  input: BuildStoragePlanInput,
): PreparedStoragePlan => {
  let infoHash = '';
  try {
    infoHash = parseTorrentMetadata(input.torrent.toString('base64')).infoHash;
  } catch (error) {
    const message = error instanceof Error ? error.message : '种子解析失败';
    throw new HttpError(400, 'TORRENT_INVALID', message);
  }
  let plan: BtStoragePlan;
  try {
    plan = buildBtStoragePlan({
      torrent: input.torrent,
      taskDir: input.taskDir,
      taskFiles: input.taskFiles,
      status: input.status,
      completedLength: input.completedLength,
      totalLength: input.totalLength,
      mode: input.mode,
      targetDir: input.targetDir,
      targetName: input.targetName,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '存储计划生成失败';
    throw new HttpError(400, 'STORAGE_PLAN_INVALID', message);
  }
  return { plan, infoHash };
};

/**
 * 校验目标路径可用
 * @param plan 存储计划
 * @param allowExisting 是否允许目标已存在
 */
export const assertStorageTarget = async (
  plan: BtStoragePlan,
  allowExisting: boolean,
): Promise<void> => {
  const exists = await pathExists(plan.targetRoot);
  if (exists && plan.mode === 'move') {
    throw new HttpError(409, 'STORAGE_TARGET_EXISTS', '目标路径已存在');
  }
  if (exists && plan.mode !== 'locate' && !allowExisting) {
    throw new HttpError(409, 'STORAGE_TARGET_EXISTS', '目标路径已存在');
  }
  if (plan.multiFile) {
    if (exists && !(await lstat(plan.targetRoot)).isDirectory()) {
      throw new HttpError(409, 'STORAGE_TARGET_INVALID', '目标路径不是目录');
    }
    return;
  }
  const targetControl = `${plan.targetRoot}.aria2`;
  const sourceControl = `${plan.sourceRoot}.aria2`;
  if (
    path.resolve(sourceControl) !== path.resolve(targetControl) &&
    (await pathExists(targetControl))
  ) {
    throw new HttpError(
      409,
      'STORAGE_TARGET_CONTROL_EXISTS',
      '目标控制文件已存在',
    );
  }
};

/**
 * 判断两个任务目标是否存在冲突
 * @param engine 引擎适配
 * @param plan 存储计划
 * @param gid 当前任务 GID
 * @param infoHash 当前种子 info hash
 */
export const assertNoStorageConflict = async (params: {
  engine: StorageEngineClient;
  plan: BtStoragePlan;
  gid: string;
  infoHash: string;
}): Promise<void> => {
  if (params.plan.mode === 'recheck') {
    return;
  }
  const [active, waiting] = await Promise.all([
    params.engine.listActive(),
    params.engine.listWaiting(),
  ]);
  const tasks = [...active, ...waiting];
  const targetRoot = params.plan.targetRoot;
  for (const task of tasks) {
    if (!task.gid || task.gid === params.gid) {
      continue;
    }
    if (
      task.infoHash &&
      task.infoHash.toLowerCase() === params.infoHash.toLowerCase()
    ) {
      throw new HttpError(
        409,
        'STORAGE_DUPLICATE_TASK',
        '已有相同种子的活动任务',
      );
    }
    for (const file of task.files ?? []) {
      const filePath = file.path ?? '';
      if (
        filePath &&
        (isPathInside(targetRoot, filePath) ||
          isPathInside(filePath, targetRoot))
      ) {
        throw new HttpError(
          409,
          'STORAGE_TARGET_OCCUPIED',
          '目标路径已被其他任务占用',
        );
      }
    }
  }
};
