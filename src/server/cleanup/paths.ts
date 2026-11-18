import { lstat, realpath, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { isPathInside } from '../core/directoryPolicy';

/** 单条目删除结果 */
export interface CleanupRemoval {
  /** 处理结果 */
  outcome: 'removed' | 'skipped' | 'failed';
  /** 释放字节数 */
  bytes: number;
  /** 失败原因 */
  error: string;
}

/** 单条目删除参数 */
export interface CleanupRemoveInput {
  /** 真实根目录 */
  root: string;
  /** 目标路径 */
  target: string;
  /** 截止时间（毫秒） */
  cutoffMs: number;
  /** 是否受保护 */
  isProtected?: (key: string) => boolean;
}

/**
 * 生成路径比较键
 * @param value 原始路径
 * @returns 比较键
 */
export const normalizeKey = (value: string): string => {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

/**
 * 读取真实路径，失败时回退绝对路径
 * @param value 原始路径
 * @returns 真实路径
 */
export const resolveRealPath = async (value: string): Promise<string> => {
  try {
    return await realpath(value);
  } catch {
    return path.resolve(value);
  }
};

/**
 * 生成条目比较键，父目录取真实路径
 * @param target 目标路径
 * @returns 比较键
 */
export const resolveEntryKey = async (target: string): Promise<string> => {
  const dir = await resolveRealPath(path.dirname(target));
  return normalizeKey(path.join(dir, path.basename(target)));
};

/**
 * 读取异常码
 * @param error 原始异常
 * @returns 异常码
 */
export const readErrorCode = (error: unknown): string =>
  (error as NodeJS.ErrnoException).code ?? '';

/**
 * 读取异常信息
 * @param error 原始异常
 * @param fallback 兜底信息
 * @returns 异常信息
 */
export const readErrorMessage = (
  error: unknown,
  fallback: string,
): string => (error instanceof Error && error.message ? error.message : fallback);

/**
 * 创建跳过结果
 * @returns 跳过结果
 */
const skipped = (): CleanupRemoval => ({
  outcome: 'skipped',
  bytes: 0,
  error: '',
});

/**
 * 判断条目是否早于截止时间
 * @param mtimeMs 修改时间
 * @param cutoffMs 截止时间
 * @returns 是否过期
 */
export const isOlderThan = (mtimeMs: number, cutoffMs: number): boolean =>
  mtimeMs < cutoffMs;

/**
 * 校验真实路径是否位于根目录内
 * @param root 真实根目录
 * @param real 真实目标路径
 * @returns 是否安全
 */
const isSafeRealPath = (root: string, real: string): boolean =>
  real !== root && isPathInside(root, real);

/**
 * 按规则删除单个文件
 * @param input 删除参数
 * @returns 删除结果
 */
export const removeFileIfEligible = async (
  input: CleanupRemoveInput,
): Promise<CleanupRemoval> => {
  try {
    const stats = await lstat(input.target);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      return skipped();
    }
    if (!isOlderThan(stats.mtimeMs, input.cutoffMs)) {
      return skipped();
    }
    const real = await realpath(input.target);
    if (!isSafeRealPath(input.root, real)) {
      return skipped();
    }
    if (
      input.isProtected?.(normalizeKey(real)) ||
      input.isProtected?.(normalizeKey(input.target))
    ) {
      return skipped();
    }
    await unlink(input.target);
    return { outcome: 'removed', bytes: stats.size, error: '' };
  } catch (error) {
    if (readErrorCode(error) === 'ENOENT') {
      return skipped();
    }
    return {
      outcome: 'failed',
      bytes: 0,
      error: readErrorMessage(error, '删除文件失败'),
    };
  }
};

/**
 * 按规则删除单个目录
 * @param input 删除参数
 * @returns 删除结果
 */
export const removeDirectoryIfEligible = async (
  input: CleanupRemoveInput,
): Promise<CleanupRemoval> => {
  try {
    const stats = await lstat(input.target);
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      return skipped();
    }
    if (!isOlderThan(stats.mtimeMs, input.cutoffMs)) {
      return skipped();
    }
    const real = await realpath(input.target);
    if (!isSafeRealPath(input.root, real)) {
      return skipped();
    }
    if (input.isProtected?.(normalizeKey(real))) {
      return skipped();
    }
    await rm(input.target, { recursive: true, force: true });
    return { outcome: 'removed', bytes: 0, error: '' };
  } catch (error) {
    if (readErrorCode(error) === 'ENOENT') {
      return skipped();
    }
    return {
      outcome: 'failed',
      bytes: 0,
      error: readErrorMessage(error, '删除目录失败'),
    };
  }
};
