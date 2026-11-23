import { constants } from 'node:fs';
import {
  lstat,
  mkdir,
  open,
  rename,
  rmdir,
  unlink,
} from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { logWarn } from '../../logger';
import type {
  BtStorageJournalFile,
  BtStoragePlan,
  BtStoragePlanFile,
} from './types';

/** 复制块大小 */
const COPY_CHUNK_SIZE = 1024 * 1024;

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
 * 归一化路径用于比较
 * @param value 原始路径
 * @returns 比较用路径
 */
const normalizePath = (value: string): string => {
  const target = path.resolve(value);
  return process.platform === 'win32' ? target.toLowerCase() : target;
};

/**
 * 判断子路径是否位于父路径内
 * @param parent 父路径
 * @param child 子路径
 * @returns 是否位于父路径内
 */
const isInside = (parent: string, child: string): boolean => {
  const base = normalizePath(parent);
  const target = normalizePath(child);
  if (base === target) {
    return true;
  }
  return target.startsWith(base.endsWith(path.sep) ? base : `${base}${path.sep}`);
};

/**
 * 复制文件内容
 * @param source 源文件
 * @param target 目标文件
 * @param signal 取消信号
 */
const copyFileContent = async (
  source: string,
  target: string,
  signal?: AbortSignal,
): Promise<void> => {
  const sourceHandle = await open(source, constants.O_RDONLY);
  let targetHandle: FileHandle | undefined;
  try {
    targetHandle = await open(
      target,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
      0o644,
    );
    const buffer = Buffer.allocUnsafe(COPY_CHUNK_SIZE);
    let position = 0;
    for (;;) {
      throwIfAborted(signal);
      const { bytesRead } = await sourceHandle.read(
        buffer,
        0,
        buffer.length,
        position,
      );
      if (bytesRead <= 0) {
        break;
      }
      let written = 0;
      while (written < bytesRead) {
        const result = await targetHandle.write(
          buffer.subarray(written, bytesRead),
          0,
          bytesRead - written,
        );
        written += result.bytesWritten;
      }
      position += bytesRead;
    }
  } finally {
    await targetHandle?.close().catch(() => undefined);
    await sourceHandle.close().catch(() => undefined);
  }
};

/**
 * 搬移单个文件
 * @param source 源文件
 * @param target 目标文件
 * @param signal 取消信号
 */
const moveSingleFile = async (
  source: string,
  target: string,
  signal?: AbortSignal,
): Promise<void> => {
  if (await pathExists(target)) {
    throw new Error('目标文件已存在');
  }
  await mkdir(path.dirname(target), { recursive: true });
  try {
    await rename(source, target);
    return;
  } catch {
    // 跨盘或占用时回退为复制后删除
  }
  try {
    await copyFileContent(source, target, signal);
    throwIfAborted(signal);
    await unlink(source);
  } catch (error) {
    if (await pathExists(target)) {
      await unlink(target).catch(() => undefined);
    }
    throw error;
  }
};

/**
 * 过滤可搬移文件
 * @param files 文件计划
 * @returns 可搬移文件
 */
const selectMovableFiles = (
  files: BtStorageJournalFile[] | BtStoragePlanFile[],
): BtStorageJournalFile[] => files.filter((file) => file.selected && !file.padding);

/**
 * 回滚单个文件
 * @param file 文件计划
 */
const rollbackFile = async (file: BtStorageJournalFile): Promise<void> => {
  if (!(await pathExists(file.target))) {
    return;
  }
  if (await pathExists(file.source)) {
    await unlink(file.target);
    return;
  }
  await mkdir(path.dirname(file.source), { recursive: true });
  await moveSingleFile(file.target, file.source);
};

/**
 * 回滚文件列表
 * @param files 文件计划
 * @returns 是否全部成功
 */
const rollbackFiles = async (
  files: BtStorageJournalFile[] | BtStoragePlanFile[],
): Promise<boolean> => {
  const entries = selectMovableFiles(files).reverse();
  let success = true;
  for (const file of entries) {
    try {
      await rollbackFile(file);
    } catch (error) {
      success = false;
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`存储回滚失败：${file.relativePath || file.source}: ${message}`);
    }
  }
  return success;
};

/**
 * 清理空父目录
 * @param startDir 起始目录
 * @param rootDir 根目录
 */
const cleanupEmptyDirs = async (
  startDir: string,
  rootDir: string,
): Promise<void> => {
  let current = path.resolve(startDir);
  const root = path.resolve(rootDir);
  while (current !== root && isInside(root, current)) {
    try {
      await rmdir(current);
    } catch {
      break;
    }
    current = path.dirname(current);
  }
};

/**
 * 搬移计划中的选中文件
 * @param params 搬移参数
 */
export const moveStorageFiles = async (params: {
  /** 存储计划 */
  plan: BtStoragePlan;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 进度回调 */
  onProgress?: (moved: number, total: number) => void;
}): Promise<void> => {
  const entries = selectMovableFiles(params.plan.files);
  const moved: BtStorageJournalFile[] = [];
  try {
    for (const file of entries) {
      throwIfAborted(params.signal);
      const info = await lstat(file.source).catch(() => null);
      if (!info || info.isSymbolicLink() || !info.isFile()) {
        throw new Error(`未找到可搬移的文件：${file.relativePath || file.source}`);
      }
      await moveSingleFile(file.source, file.target, params.signal);
      moved.push(file);
      params.onProgress?.(moved.length, entries.length);
    }
  } catch (error) {
    await rollbackFiles(moved);
    throw error;
  }
  const rootDir = params.plan.multiFile
    ? params.plan.sourceRoot
    : path.dirname(params.plan.sourceRoot);
  for (const file of moved) {
    await cleanupEmptyDirs(path.dirname(file.source), rootDir);
  }
};

/**
 * 清理已搬移任务的源侧控制文件与空根目录
 * @param plan 存储计划
 */
export const cleanupMovedSource = async (plan: BtStoragePlan): Promise<void> => {
  try {
    await unlink(`${plan.sourceRoot}.aria2`);
  } catch {
    // 控制文件不存在时忽略
  }
  if (!plan.multiFile) {
    return;
  }
  try {
    await rmdir(plan.sourceRoot);
  } catch {
    // 仍有未选中文件时保留目录
  }
};

/**
 * 回滚计划中的文件
 * @param plan 存储计划
 * @returns 是否全部成功
 */
export const rollbackStorageFiles = async (
  plan: BtStoragePlan,
): Promise<boolean> => rollbackFiles(plan.files);

/**
 * 回滚 journal 中的文件
 * @param files 文件计划
 * @returns 是否全部成功
 */
export const rollbackJournalFiles = async (
  files: BtStorageJournalFile[],
): Promise<boolean> => rollbackFiles(files);
