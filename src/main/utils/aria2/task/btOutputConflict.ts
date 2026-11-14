import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { aria2Logger } from '../../logger';
import type { BtStorageJournalRecord } from '../types/btStorage';
import { getAria2StorageJournal } from '../storage/Aria2StorageJournal';
import {
  hasReservedOutputOverlap,
} from './btOutputReservation';
import {
  directoriesOverlap,
  outputPathIdentity,
} from './outputPathIdentity';

/** 同名输出冲突 */
export interface BtOutputConflict {
  /** 冲突类型 */
  reason: 'existing-files';
  /** 冲突路径 */
  existingPath: string;
}

/**
 * 生成单文件任务的输出路径集合
 * 单文件任务除负载文件外还会读写同名 .aria2 控制文件
 * @param payloadPath 负载路径
 * @param multiFile 是否多文件任务
 * @returns 输出路径列表
 */
export const btOutputPaths = (
  payloadPath: string,
  multiFile: boolean,
): string[] =>
  multiFile ? [payloadPath] : [payloadPath, `${payloadPath}.aria2`];

/**
 * 判断路径是否存在
 * @param target 目标路径
 * @returns 是否存在
 */
const pathExists = async (target: string): Promise<boolean> => {
  try {
    await lstat(target);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
};

/**
 * 判断 .aria2 控制文件是否存在
 * @param payloadPath 负载路径
 * @returns 是否存在
 */
export const hasBtControlFile = async (
  payloadPath: string,
): Promise<boolean> => pathExists(`${payloadPath}.aria2`);

/**
 * 判断目标输出是否已存在
 * 同时检查负载文件与 .aria2 控制文件，避免接管其他任务的半成品
 * @param saveDir 保存目录
 * @param name 目标名称
 * @param multiFile 是否多文件任务
 * @returns 已存在的路径或空
 */
export const findExistingOutputPath = async (
  saveDir: string,
  name: string,
  multiFile: boolean,
): Promise<string> => {
  const payloadPath = path.join(saveDir, name);
  for (const target of btOutputPaths(payloadPath, multiFile)) {
    if (await pathExists(target)) {
      return target;
    }
  }
  return '';
};

/**
 * 检查输出冲突
 * 磁盘已有同名文件、同名控制文件或已有预留均视为冲突
 * @param saveDir 保存目录
 * @param name 目标名称
 * @param multiFile 是否多文件任务
 * @param excludeId 排除的预留标识
 * @returns 冲突信息或空
 */
export const findBtOutputConflict = async (
  saveDir: string,
  name: string,
  multiFile: boolean,
  excludeId?: string,
): Promise<BtOutputConflict | null> => {
  const existingPath = await findExistingOutputPath(saveDir, name, multiFile);
  if (existingPath) {
    return { reason: 'existing-files', existingPath };
  }
  const targets = btOutputPaths(path.join(saveDir, name), multiFile);
  if (hasReservedOutputOverlap(targets, excludeId)) {
    return { reason: 'existing-files', existingPath: path.join(saveDir, name) };
  }
  return null;
};

/**
 * 判断目标目录是否与运行中的 BT 存储操作重叠
 * move/locate 会搬移并重建任务，此时新增同目录任务会产生不可控竞争
 * @param dirs 目标目录列表
 * @throws 与存储操作重叠时抛出可读错误
 */
export const assertNoBtStorageOperationOverlap = async (
  dirs: readonly string[],
): Promise<void> => {
  const roots = [...new Set(dirs.filter(Boolean).map(outputPathIdentity))];
  if (roots.length === 0) {
    return;
  }
  let running: BtStorageJournalRecord[] = [];
  try {
    running = getAria2StorageJournal().listRunning();
  } catch (error) {
    aria2Logger.warn(
      '[Yuna-Aria2] 读取存储操作日志失败:',
      (error as Error).message,
    );
    return;
  }
  for (const record of running) {
    const paths = [
      record.sourceDir,
      record.targetDir,
      record.sourceRoot,
      record.targetRoot,
    ].filter((item): item is string => Boolean(item));
    const overlaps = paths.some((item) => {
      const owned = outputPathIdentity(item);
      return roots.some(
        (root) =>
          directoriesOverlap(owned, root) || directoriesOverlap(root, owned),
      );
    });
    if (overlaps) {
      throw new Error('目标目录正在执行 BT 存储操作，请稍后再添加任务');
    }
  }
};
