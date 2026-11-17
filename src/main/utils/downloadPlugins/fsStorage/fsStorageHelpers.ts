import { randomUUID } from 'node:crypto';
import type { Stats } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { FsStoragePathError } from './pathSandbox';
import { FsStorageError, type FsStorageEntry } from './fsStorageTypes';

/** 归一化存储错误 */
export const toStorageError = (error: unknown): never => {
  if (error instanceof FsStorageError) {
    throw error;
  }
  if (error instanceof FsStoragePathError) {
    throw new FsStorageError(error.code, error.message);
  }
  const err = error as NodeJS.ErrnoException;
  if (err.code === 'ENOENT') {
    throw new FsStorageError('fs.storage.not_found', '路径不存在');
  }
  if (err.code === 'EISDIR') {
    throw new FsStorageError('fs.storage.not_a_file', '路径不是文件');
  }
  if (err.code === 'ENOTDIR') {
    throw new FsStorageError('fs.storage.not_a_directory', '路径不是目录');
  }
  if (err.code === 'EEXIST') {
    throw new FsStorageError('fs.storage.already_exists', '路径已存在');
  }
  throw error;
};

/**
 * 读取文件大小，不存在返回 null
 * @param target 目标路径
 * @returns 文件大小
 */
export const readFileSize = async (target: string): Promise<number | null> => {
  try {
    const stat = await fsp.lstat(target);
    if (stat.isDirectory()) {
      throw new FsStorageError('fs.storage.not_a_file', '路径不是文件');
    }
    return stat.size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    return toStorageError(error);
  }
};

/**
 * 递归统计用量，跳过符号链接
 * @param root 存储根目录
 * @returns 用量
 */
export const scanStorageUsage = async (
  root: string,
): Promise<{ bytes: number; files: number }> => {
  const result = { bytes: 0, files: 0 };
  const walk = async (dir: string): Promise<void> => {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const target = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(target);
        continue;
      }
      const stat = await fsp.lstat(target);
      result.files += 1;
      result.bytes += stat.size;
    }
  };
  await walk(root);
  return result;
};

/**
 * 编码写入数据
 * @param data 写入数据
 * @param encoding 文本编码
 * @returns 字节
 */
export const encodeStorageData = (
  data: string | Uint8Array,
  encoding: 'utf8' | 'base64',
): Buffer => {
  if (typeof data !== 'string') {
    return Buffer.from(data);
  }
  return Buffer.from(data, encoding);
};

/**
 * 原子写入文件
 * @param target 目标路径
 * @param data 写入字节
 */
export const atomicWriteFile = async (
  target: string,
  data: Buffer,
): Promise<void> => {
  await fsp.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const temporary = path.join(
    path.dirname(target),
    `.yuna-tmp-${randomUUID()}`,
  );
  try {
    await fsp.writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
    await fsp.rename(temporary, target);
  } catch (error) {
    await fsp.rm(temporary, { force: true }).catch(() => undefined);
    return toStorageError(error);
  }
};

/**
 * 构造目录条目
 * @param base 相对目录前缀
 * @param name 条目名称
 * @param stat 文件信息
 * @returns 目录条目
 */
export const toStorageEntry = (
  base: string,
  name: string,
  stat: Stats,
): FsStorageEntry => ({
  path: `${base}${name}`,
  name,
  size: stat.size,
  isFile: stat.isFile(),
  isDirectory: stat.isDirectory(),
  mtimeMs: stat.mtimeMs,
});
