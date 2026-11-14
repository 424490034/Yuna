import { constants } from 'node:fs';
import {
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  rmdir,
  stat,
  unlink,
} from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { aria2Logger } from '../../logger';
import type {
  BtStorageJournalFile,
  BtStoragePlan,
  BtStoragePlanFile,
} from '../types/btStorage';

/** 断言目标参数 */
export interface AssertStorageTargetParams {
  /** 存储计划 */
  plan: BtStoragePlan;
  /** 是否允许目标已存在 */
  allowExisting: boolean;
}

/** 搬移参数 */
export interface MoveBtStorageFilesParams {
  /** 存储计划 */
  plan: BtStoragePlan;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 进度回调 */
  onProgress?: (moved: number, total: number) => void;
}

/** 复制块大小 */
const COPY_CHUNK_SIZE = 1024 * 1024;

/** 检查取消信号 */
const throwIfAborted = (signal?: AbortSignal): void => {
  // 未取消时直接返回
  if (!signal?.aborted) {
    return;
  }
  const reason: unknown = signal.reason;
  throw reason instanceof Error ? reason : new Error('操作已取消');
};

/** 判断路径是否存在 */
const pathExists = async (target: string): Promise<boolean> => {
  // 使用 lstat 避免跟随符号链接
  try {
    await lstat(target);
    return true;
  } catch {
    return false;
  }
};

/** 归一化路径用于比较 */
const normalizePath = (value: string): string => {
  // Windows 路径忽略大小写
  const target = resolve(value);
  return process.platform === 'win32' ? target.toLowerCase() : target;
};

/** 判断子路径是否位于父路径内 */
const isInside = (parent: string, child: string): boolean => {
  // 相同路径视为包含
  const base = normalizePath(parent);
  const target = normalizePath(child);
  if (base === target) {
    return true;
  }
  return target.startsWith(base.endsWith(sep) ? base : `${base}${sep}`);
};

/** 记录回滚警告 */
const warnRollback = (message: string): void => {
  aria2Logger.warn('[Aria2-BtStorage] 回滚失败:', message);
};

/** 复制文件内容 */
const copyFileContent = async (
  source: string,
  target: string,
  signal?: AbortSignal,
): Promise<void> => {
  // 使用排他写入避免覆盖已有目标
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
      const { bytesRead } = await sourceHandle.read(buffer, 0, buffer.length, position);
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

/** 搬移单个文件 */
const moveSingleFile = async (
  source: string,
  target: string,
  signal?: AbortSignal,
): Promise<void> => {
  // 目标已存在时拒绝覆盖
  if (await pathExists(target)) {
    throw new Error('目标文件已存在');
  }
  await mkdir(dirname(target), { recursive: true });
  try {
    // 同盘优先使用重命名
    await rename(source, target);
    return;
  } catch {
    // 跨盘或占用时回退复制后删除
  }
  try {
    await copyFileContent(source, target, signal);
    throwIfAborted(signal);
    await unlink(source);
  } catch (err) {
    // 复制失败时清理残留目标
    if (await pathExists(target)) {
      await unlink(target).catch(() => undefined);
    }
    throw err;
  }
};

/** 键值排序后的搬移条目 */
const selectMovableFiles = (
  files: BtStorageJournalFile[] | BtStoragePlanFile[],
): BtStorageJournalFile[] =>
  files.filter((file) => file.selected && !file.padding);

/** 回滚单个文件 */
const rollbackFile = async (file: BtStorageJournalFile): Promise<void> => {
  // 目标不存在时无需回滚
  if (!(await pathExists(file.target))) {
    return;
  }
  // 源已存在时以源为准，删除目标
  if (await pathExists(file.source)) {
    await unlink(file.target);
    return;
  }
  await mkdir(dirname(file.source), { recursive: true });
  await moveSingleFile(file.target, file.source);
};

/** 回滚文件列表 */
const rollbackFiles = async (
  files: BtStorageJournalFile[] | BtStoragePlanFile[],
): Promise<boolean> => {
  // 逆序回滚已搬移文件
  const entries = selectMovableFiles(files).reverse();
  let success = true;
  for (const file of entries) {
    try {
      await rollbackFile(file);
    } catch (err) {
      success = false;
      warnRollback(`${file.relativePath || file.source}: ${(err as Error).message}`);
    }
  }
  return success;
};

/** 清理空父目录 */
const cleanupEmptyDirs = async (startDir: string, rootDir: string): Promise<void> => {
  // 逐级向上删除，保留任务根目录
  let current = resolve(startDir);
  const root = resolve(rootDir);
  while (current !== root && isInside(root, current)) {
    try {
      await rmdir(current);
    } catch {
      break;
    }
    current = dirname(current);
  }
};

/** 解析目标目录真实路径 */
export const resolveStorageDirectory = async (
  directory: string | undefined,
  create: boolean,
): Promise<string> => {
  // 空目录直接拒绝
  if (!directory || !directory.trim()) {
    throw new Error('缺少目标目录');
  }
  const target = resolve(directory);
  if (create) {
    await mkdir(target, { recursive: true });
  }
  let real: string;
  try {
    real = await realpath(target);
  } catch {
    throw new Error('目标目录不存在');
  }
  if (!(await stat(real)).isDirectory()) {
    throw new Error('目标路径不是目录');
  }
  return real;
};

/** 校验存储目标可用性 */
export const assertStorageTarget = async (
  params: AssertStorageTargetParams,
): Promise<void> => {
  const { plan, allowExisting } = params;
  const exists = await pathExists(plan.targetRoot);
  // 搬移模式禁止目标根已存在，定位模式允许复用
  if (exists && plan.mode === 'move') {
    throw new Error('目标路径已存在');
  }
  if (exists && plan.mode !== 'locate' && !allowExisting) {
    throw new Error('目标路径已存在');
  }
  if (plan.multiFile) {
    // 多文件目标任务根必须是目录
    if (exists && !(await lstat(plan.targetRoot)).isDirectory()) {
      throw new Error('目标路径不是目录');
    }
    return;
  }
  // 单文件检查 aria2 控制文件冲突
  const sourceControl = `${plan.sourceRoot}.aria2`;
  const targetControl = `${plan.targetRoot}.aria2`;
  if (
    normalizePath(sourceControl) !== normalizePath(targetControl) &&
    (await pathExists(targetControl))
  ) {
    throw new Error('目标控制文件已存在');
  }
};

/** 搬移选中文件 */
export const moveBtStorageFiles = async (
  params: MoveBtStorageFilesParams,
): Promise<void> => {
  const entries = selectMovableFiles(params.plan.files);
  const moved: BtStorageJournalFile[] = [];
  try {
    for (const file of entries) {
      throwIfAborted(params.signal);
      const info = await lstat(file.source).catch(() => null);
      // 选中文件必须存在且为普通文件
      if (!info || info.isSymbolicLink() || !info.isFile()) {
        throw new Error(`未找到可搬移的文件：${file.relativePath || file.source}`);
      }
      await moveSingleFile(file.source, file.target, params.signal);
      moved.push(file);
      params.onProgress?.(moved.length, entries.length);
    }
  } catch (err) {
    // 取消或任一失败时回滚本次已搬移文件
    await rollbackFiles(moved);
    throw err;
  }
  // 全部成功后清理源目录空父目录
  const rootDir = params.plan.multiFile
    ? params.plan.sourceRoot
    : dirname(params.plan.sourceRoot);
  for (const file of moved) {
    await cleanupEmptyDirs(dirname(file.source), rootDir);
  }
};

/**
 * 清理已搬移任务的源侧控制文件与空根目录
 * @param plan 存储计划
 */
export const cleanupMovedSource = async (
  plan: BtStoragePlan,
): Promise<void> => {
  // 删除旧任务残留的 aria2 控制文件
  try {
    await unlink(`${plan.sourceRoot}.aria2`);
  } catch {
    // 控制文件不存在时忽略
  }
  if (!plan.multiFile) {
    return;
  }
  // 多文件任务根目录为空时一并删除
  try {
    await rmdir(plan.sourceRoot);
  } catch {
    // 仍有未选中文件时保留目录
  }
};

/** 回滚存储计划中的文件 */
export const rollbackBtStorageFiles = async (
  plan: BtStoragePlan,
): Promise<boolean> => {
  return rollbackFiles(plan.files);
};

/** 回滚 journal 中的文件 */
export const rollbackJournalFiles = async (
  files: BtStorageJournalFile[],
): Promise<boolean> => {
  return rollbackFiles(files);
};
