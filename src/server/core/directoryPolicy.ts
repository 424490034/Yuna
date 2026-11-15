import path from 'node:path';
import fs from 'node:fs/promises';
import { HttpError } from './errors';
import type { DirectoryPolicy } from './types';

/** Windows 路径比较需要忽略大小写 */
const CASE_INSENSITIVE = process.platform === 'win32';

/**
 * 归一化路径用于比较
 * @param value 原始路径
 * @returns 比较用路径
 */
const normalizeForCompare = (value: string): string => {
  const resolved = path.resolve(value);
  return CASE_INSENSITIVE ? resolved.toLowerCase() : resolved;
};

/**
 * 判断 child 是否位于 parent 目录内
 * @param parent 父目录
 * @param child 子路径
 * @returns 是否在目录内（包含自身）
 */
export const isPathInside = (parent: string, child: string): boolean => {
  const base = normalizeForCompare(parent);
  const target = normalizeForCompare(child);
  const relative = path.relative(base, target);
  if (relative === '') {
    return true;
  }
  return !relative.startsWith('..') && !path.isAbsolute(relative);
};

/**
 * 校验并归一化请求目录
 * @param policy 目录策略
 * @param requested 请求目录
 * @returns 归一化后的绝对路径
 */
export const normalizeDirectory = (
  policy: DirectoryPolicy,
  requested?: string,
): string => {
  const value = (requested || '').trim();
  const target = value ? path.resolve(value) : path.resolve(policy.defaultDir);
  if (value && !path.isAbsolute(value)) {
    throw new HttpError(
      400,
      'DIRECTORY_NOT_ABSOLUTE',
      `下载目录必须为绝对路径：${value}`,
    );
  }
  const allowed = policy.allowedDirs.some((dir) => isPathInside(dir, target));
  if (!allowed) {
    throw new HttpError(
      400,
      'DIRECTORY_NOT_ALLOWED',
      `下载目录不在允许范围内：${target}`,
    );
  }
  return target;
};

/**
 * 读取目录真实路径，不存在时返回原路径
 * @param target 目标目录
 * @returns 真实路径
 */
const realPathOrSelf = async (target: string): Promise<string> => {
  try {
    return await fs.realpath(target);
  } catch {
    return path.resolve(target);
  }
};

/**
 * 确保目录存在并校验真实路径仍在白名单内
 * @param policy 目录策略
 * @param requested 请求目录
 * @returns 可安全写入的真实目录
 */
export const ensureDirectory = async (
  policy: DirectoryPolicy,
  requested?: string,
): Promise<string> => {
  const target = normalizeDirectory(policy, requested);
  await fs.mkdir(target, { recursive: true });
  const realTarget = await realPathOrSelf(target);
  const allowedRealDirs = await Promise.all(
    policy.allowedDirs.map((dir) => realPathOrSelf(dir)),
  );
  const allowed = allowedRealDirs.some((dir) => isPathInside(dir, realTarget));
  if (!allowed) {
    throw new HttpError(
      400,
      'DIRECTORY_NOT_ALLOWED',
      `下载目录真实路径不在允许范围内：${realTarget}`,
    );
  }
  return realTarget;
};

/**
 * 创建目录（用于服务启动时初始化默认目录）
 * @param target 目录路径
 */
export const ensureDirectoryExists = async (target: string): Promise<void> => {
  await fs.mkdir(path.resolve(target), { recursive: true });
};
