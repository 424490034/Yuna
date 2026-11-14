import { constants } from 'node:fs';
import {
  copyFile,
  link,
  lstat,
  mkdtemp,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { TorrentError } from './types';

/** 保存参数 */
export interface SaveTorrentFileOptions {
  /** 种子文件字节 */
  bytes: Buffer;
  /** 来源绝对路径 */
  sourcePath: string;
  /** 来源是否为目录 */
  directory: boolean;
  /** 用户选择的目标路径 */
  targetPath: string;
}

/**
 * 判断两个状态是否指向同一文件系统对象
 * @param left 左侧状态
 * @param right 右侧状态
 * @returns 是否相同
 */
const sameIdentity = (
  left: { dev: number; ino: number },
  right: { dev: number; ino: number },
): boolean => left.dev === right.dev && left.ino === right.ino;

/**
 * 原子发布新文件，不覆盖已存在目标
 * @param file 临时文件
 * @param target 目标路径
 */
const publishNewFile = async (file: string, target: string): Promise<void> => {
  try {
    await link(file, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (
      !['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(
        code ?? '',
      )
    ) {
      throw error;
    }
    await copyFile(file, target, constants.COPYFILE_EXCL);
  }
};

/**
 * 保存种子文件
 * 拒绝覆盖来源本身、写入来源目录以及跟随目标符号链接
 * @param options 保存参数
 * @returns 最终保存路径
 */
export const saveTorrentFile = async (
  options: SaveTorrentFileOptions,
): Promise<string> => {
  const { bytes, sourcePath, directory, targetPath } = options;
  const parent = await realpath(path.dirname(targetPath));
  const target = path.join(parent, path.basename(targetPath));
  const sourceStat = await lstat(sourcePath);
  const relativeFromSource = path.relative(sourcePath, target);
  if (!relativeFromSource) {
    throw new TorrentError('invalid-source', '不能覆盖种子来源文件');
  }
  if (
    directory &&
    relativeFromSource !== '..' &&
    !relativeFromSource.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativeFromSource)
  ) {
    throw new TorrentError('invalid-source', '不能把种子文件保存到来源目录内');
  }
  const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  });
  if (existing) {
    if (
      existing.isSymbolicLink() ||
      !existing.isFile() ||
      sameIdentity(sourceStat, existing)
    ) {
      throw new TorrentError('invalid-source', '目标路径不可用');
    }
    if (directory) {
      for (let current = path.dirname(target); ; current = path.dirname(current)) {
        const currentStat = await lstat(current);
        if (sameIdentity(sourceStat, currentStat)) {
          throw new TorrentError(
            'invalid-source',
            '不能把种子文件保存到来源目录内',
          );
        }
        const next = path.dirname(current);
        if (next === current) {
          break;
        }
      }
    }
  }
  if (path.dirname(target) === sourcePath) {
    throw new TorrentError('invalid-source', '目标路径不可用');
  }
  const staging = await mkdtemp(path.join(parent, '.yuna-torrent-'));
  try {
    const file = path.join(staging, 'metainfo');
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
    if (existing) {
      await rename(file, target);
    } else {
      await publishNewFile(file, target);
    }
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
  return target;
};
