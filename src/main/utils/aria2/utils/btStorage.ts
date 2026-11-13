import {
  copyFile,
  lstat,
  mkdir,
  rename,
  rmdir,
  stat,
  unlink,
} from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { Aria2Application } from '../Aria2Application';
import { aria2Logger } from '../../logger';
import { getRelativeTaskPath } from './btTask';

/** 引擎客户端类型 */
export type BtStorageEngineClient = NonNullable<
  typeof Aria2Application.engineClient
>;

/** 文件搬移参数 */
export interface MoveTaskFilesParams {
  /** 原目录 */
  sourceDir: string;
  /** 目标目录 */
  targetDir: string;
  /** 文件路径列表 */
  filePaths: string[];
}

/** 重新添加种子参数 */
export interface AddTorrentForStorageParams {
  /** 引擎客户端 */
  client: BtStorageEngineClient;
  /** 种子字节 */
  torrent: Buffer;
  /** 任务选项 */
  options: Record<string, string>;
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
 * 判断路径是否为文件
 * @param target 目标路径
 * @returns 是否为文件
 */
const isFilePath = async (target: string): Promise<boolean> => {
  try {
    return (await stat(target)).isFile();
  } catch {
    return false;
  }
};

/**
 * 校验并准备目标目录
 * @param directory 目标目录
 * @param create 是否创建目录
 * @returns 目标目录绝对路径
 */
export const requireDirectory = async (
  directory: string | undefined,
  create: boolean,
): Promise<string> => {
  if (!directory) {
    throw new Error('缺少目标目录');
  }
  const target = resolve(directory);
  if (create) {
    await mkdir(target, { recursive: true });
  }
  if (!(await pathExists(target)) || !(await stat(target)).isDirectory()) {
    throw new Error('目标目录不存在');
  }
  return target;
};

/**
 * 移除旧任务
 * @param client 引擎客户端
 * @param gid 任务 GID
 * @param status 任务状态
 */
export const removeTaskForStorage = async (
  client: BtStorageEngineClient,
  gid: string,
  status: string,
): Promise<void> => {
  // 完成、失败和已移除任务从结果记录中清空
  if (status === 'complete' || status === 'error' || status === 'removed') {
    await client.removeTaskResult(gid);
    return;
  }
  // 进行中任务优先移除，失败时强制移除
  try {
    await client.removeTask({ gid });
  } catch {
    await client.forceRemoveTask({ gid });
  }
};

/**
 * 按需恢复任务
 * @param client 引擎客户端
 * @param gid 任务 GID
 * @param resume 是否恢复
 */
export const resumeTaskIfNeeded = async (
  client: BtStorageEngineClient,
  gid: string,
  resume: boolean,
): Promise<void> => {
  if (!resume) {
    return;
  }
  try {
    await client.resumeTask({ gid });
  } catch (err) {
    aria2Logger.warn('[Aria2-Server] 恢复任务失败:', (err as Error).message);
  }
};

/**
 * 添加种子任务
 * @param params 添加参数
 * @returns 新任务 GID
 */
export const addTorrentForStorage = async ({
  client,
  torrent,
  options,
}: AddTorrentForStorageParams): Promise<string> => {
  return client.addTorrent({
    torrent: torrent.toString('base64'),
    options,
  });
};

/**
 * 搬移单个文件
 * @param source 源文件
 * @param target 目标文件
 */
const moveFile = async (source: string, target: string): Promise<void> => {
  try {
    // 同盘优先使用重命名
    await rename(source, target);
    return;
  } catch {
    // 跨盘或占用时回退复制后删除源文件
  }
  try {
    await copyFile(source, target);
    await unlink(source);
  } catch (err) {
    // 复制失败时清理可能残留的目标文件
    if (await pathExists(target)) {
      await unlink(target).catch(() => undefined);
    }
    throw err;
  }
};

/**
 * 清理搬移后留下的空目录
 * @param startDir 起始目录
 * @param rootDir 任务根目录
 */
const cleanupEmptyDirs = async (
  startDir: string,
  rootDir: string,
): Promise<void> => {
  const root = resolve(rootDir);
  let current = resolve(startDir);
  // 逐级向上删除空目录，保留任务根目录
  while (current !== root) {
    const rel = relative(root, current);
    if (!rel || rel.startsWith('..')) {
      break;
    }
    try {
      await rmdir(current);
    } catch {
      break;
    }
    current = dirname(current);
  }
};

/**
 * 按相对路径搬移任务文件
 * @param params 搬移参数
 */
export const moveTaskFiles = async ({
  sourceDir,
  targetDir,
  filePaths,
}: MoveTaskFilesParams): Promise<void> => {
  const errors: string[] = [];
  const moved: Array<{ source: string; target: string }> = [];
  for (const filePath of filePaths) {
    // 仅搬移任务目录内的已存在文件
    const rel = getRelativeTaskPath(filePath, sourceDir);
    if (!rel) {
      continue;
    }
    const source = resolve(sourceDir, rel);
    const target = resolve(targetDir, rel);
    // 目标与源相同则无需搬移
    if (source === target) {
      continue;
    }
    // 禁止覆盖目标目录已有文件，避免静默丢失数据
    if (await pathExists(target)) {
      errors.push(`${rel}: 目标目录已存在同名文件`);
      continue;
    }
    if (!(await isFilePath(source))) {
      continue;
    }
    try {
      await mkdir(dirname(target), { recursive: true });
      await moveFile(source, target);
      moved.push({ source, target });
    } catch (err) {
      errors.push(`${rel}: ${(err as Error).message}`);
    }
  }
  if (errors.length > 0) {
    // 搬移失败时回滚已完成的文件，避免留下半搬移状态
    for (const { source, target } of moved.reverse()) {
      try {
        await moveFile(target, source);
      } catch (rollbackError) {
        aria2Logger.warn(
          '[Aria2-Server] 回滚搬移文件失败:',
          (rollbackError as Error).message,
        );
      }
    }
    throw new Error(`移动文件失败：${errors[0]}`);
  }
  // 全部成功后再清理源目录，保证失败回滚有落点
  for (const { source } of moved) {
    await cleanupEmptyDirs(dirname(source), sourceDir);
  }
};
