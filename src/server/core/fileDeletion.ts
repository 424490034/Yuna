import { constants } from 'node:fs';
import {
  copyFile,
  lstat,
  mkdir,
  realpath,
  rename,
  rm,
  unlink,
} from 'node:fs/promises';
import path from 'node:path';
import { isPathInside } from './directoryPolicy';

/** 任务文件删除模式 */
export type FileDeleteMode = 'permanent' | 'trash';

/** 任务文件删除策略 */
export interface FileDeletionPolicy {
  /** 删除模式 */
  mode: FileDeleteMode;
  /** 回收站根目录，回收站模式必填 */
  trashDir: string;
}

/** 默认永久删除策略 */
export const DEFAULT_FILE_DELETION_POLICY: FileDeletionPolicy = {
  mode: 'permanent',
  trashDir: '',
};

/** 文件系统操作集合，便于测试跨设备与失败分支 */
export interface FileDeletionOps {
  /** 读取文件状态 */
  lstat: typeof lstat;
  /** 解析真实路径 */
  realpath: typeof realpath;
  /** 重命名移动 */
  rename: typeof rename;
  /** 跨设备复制 */
  copyFile: typeof copyFile;
  /** 删除源文件 */
  unlink: typeof unlink;
  /** 删除文件或空目录 */
  rm: typeof rm;
  /** 创建目录 */
  mkdir: typeof mkdir;
}

/** 默认文件系统操作 */
export const DEFAULT_FILE_DELETION_OPS: FileDeletionOps = {
  lstat,
  realpath,
  rename,
  copyFile,
  unlink,
  rm,
  mkdir,
};

/** 删除任务文件入参 */
export interface DeleteTaskFilesInput {
  /** 任务目录真实路径 */
  root: string;
  /** 任务文件路径列表 */
  filePaths: readonly string[];
  /** 删除策略 */
  policy: FileDeletionPolicy;
  /** 任务 GID，用于回收站子目录标识 */
  gid: string;
  /** 当前时间，测试可注入 */
  now?: Date;
  /** 文件系统操作覆盖，测试可注入 */
  ops?: Partial<FileDeletionOps>;
}

/** 删除任务文件结果 */
export interface DeleteTaskFilesResult {
  /** 已从原位置移除的文件数 */
  removed: number;
  /** 已移入回收站的文件数 */
  trashed: number;
  /** 失败文件数 */
  failed: number;
  /** 首个失败原因 */
  error: string;
  /** 本次回收站任务子目录，未创建时为空 */
  trashTargetDir: string;
}

/**
 * 读取错误码
 * @param error 原始异常
 * @returns 错误码
 */
const readErrorCode = (error: unknown): string =>
  (error as NodeJS.ErrnoException).code ?? '';

/**
 * 提取错误消息
 * @param error 原始异常
 * @param fallback 兜底消息
 * @returns 可读消息
 */
const readErrorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error ? error.message || fallback : fallback;

/**
 * 校验删除策略
 * 永久删除无需回收站目录；回收站模式必须配置绝对路径
 * @param policy 删除策略
 */
export const assertFileDeletionPolicy = (policy: FileDeletionPolicy): void => {
  if (policy.mode !== 'trash') {
    return;
  }
  if (!policy.trashDir.trim()) {
    throw new Error('未配置回收站目录，无法移入回收站');
  }
  if (!path.isAbsolute(policy.trashDir)) {
    throw new Error('回收站目录必须为绝对路径');
  }
};

/**
 * 生成回收站任务子目录名称
 * @param gid 任务 GID
 * @param now 当前时间
 * @returns 子目录名称
 */
const buildTrashFolderName = (gid: string, now: Date): string => {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp = [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
  ].join('');
  const clock = [
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
  const safeGid = (gid.replace(/[^0-9A-Za-z_-]/g, '_').slice(0, 64) || 'task');
  return `${stamp}-${clock}-${safeGid}`;
};

/**
 * 确保回收站根目录可用并返回真实路径
 * @param trashDir 回收站根目录
 * @param ops 文件系统操作
 * @returns 回收站真实路径
 */
const prepareTrashRoot = async (
  trashDir: string,
  ops: FileDeletionOps,
): Promise<string> => {
  try {
    await ops.mkdir(trashDir, { recursive: true });
  } catch (error) {
    throw new Error(`回收站目录不可用：${readErrorMessage(error, trashDir)}`);
  }
  let resolved: string;
  try {
    resolved = await ops.realpath(trashDir);
  } catch (error) {
    throw new Error(
      `回收站目录不可用：${readErrorMessage(error, trashDir)}`,
    );
  }
  const stats = await ops.lstat(resolved);
  if (!stats.isDirectory()) {
    throw new Error(`回收站路径不是目录：${trashDir}`);
  }
  return resolved;
};

/**
 * 创建本次任务的回收站子目录
 * 同一时间戳与任务重复删除时自动追加序号，避免覆盖历史文件
 * @param trashRoot 回收站真实路径
 * @param gid 任务 GID
 * @param now 当前时间
 * @param ops 文件系统操作
 * @returns 任务回收站子目录
 */
const createTrashTargetDir = async (
  { trashRoot, gid, now, ops }: {
    /** 回收站真实路径 */
    trashRoot: string;
    /** 任务 GID */
    gid: string;
    /** 当前时间 */
    now: Date;
    /** 文件系统操作 */
    ops: FileDeletionOps;
  },
): Promise<string> => {
  const baseName = buildTrashFolderName(gid, now);
  for (let index = 1; index <= 1000; index += 1) {
    const candidate = path.join(
      trashRoot,
      index === 1 ? baseName : `${baseName}-${index}`,
    );
    try {
      await ops.mkdir(candidate);
      return candidate;
    } catch (error) {
      if (readErrorCode(error) === 'EEXIST') {
        continue;
      }
      throw error;
    }
  }
  throw new Error('回收站目录冲突过多，无法创建任务子目录');
};

/**
 * 选择任务目录内的源文件真实路径
 * @param root 任务目录真实路径
 * @param filePath 文件路径
 * @param ops 文件系统操作
 * @returns 源文件真实路径，跳过时返回空字符串
 */
const resolveSourceFile = async (
  root: string,
  filePath: string,
  ops: FileDeletionOps,
): Promise<string> => {
  const target = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(root, filePath);
  if (!isPathInside(root, target) || target === root) {
    return '';
  }

  let stats;
  try {
    stats = await ops.lstat(target);
  } catch (error) {
    if (readErrorCode(error) === 'ENOENT') {
      return '';
    }
    throw error;
  }
  // 目录与符号链接不参与文件删除，避免删除目录内容或逃逸到目录外
  if (stats.isDirectory() || stats.isSymbolicLink()) {
    return '';
  }

  let realTarget: string;
  try {
    realTarget = await ops.realpath(target);
  } catch {
    return '';
  }
  if (!isPathInside(root, realTarget) || realTarget === root) {
    return '';
  }
  return realTarget;
};

/**
 * 判断路径是否存在
 * @param target 目标路径
 * @param ops 文件系统操作
 * @returns 是否存在
 */
const pathExists = async (
  target: string,
  ops: FileDeletionOps,
): Promise<boolean> => {
  try {
    await ops.lstat(target);
    return true;
  } catch (error) {
    if (readErrorCode(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
};

/**
 * 生成不冲突的回收站目标文件路径
 * @param targetDir 任务回收站子目录
 * @param relativePath 相对任务目录的路径
 * @param ops 文件系统操作
 * @returns 目标文件路径
 */
const resolveUniqueDestination = async (
  targetDir: string,
  relativePath: string,
  ops: FileDeletionOps,
): Promise<string> => {
  const baseTarget = path.join(targetDir, relativePath);
  if (!isPathInside(targetDir, baseTarget) || baseTarget === targetDir) {
    throw new Error('目标文件路径越界');
  }
  const dir = path.dirname(baseTarget);
  const ext = path.extname(baseTarget);
  const name = path.basename(baseTarget, ext);
  for (let index = 0; index < 1000; index += 1) {
    const candidate =
      index === 0 ? baseTarget : path.join(dir, `${name} (${index})${ext}`);
    if (!(await pathExists(candidate, ops))) {
      return candidate;
    }
  }
  throw new Error('回收站目标文件冲突过多');
};

/**
 * 清理从源目录开始逐级为空的父目录
 * @param root 任务目录真实路径
 * @param source 已删除文件路径
 * @param ops 文件系统操作
 */
const cleanupEmptyParents = async (
  root: string,
  source: string,
  ops: FileDeletionOps,
): Promise<void> => {
  let parent = path.dirname(source);
  while (isPathInside(root, parent) && path.resolve(parent) !== root) {
    try {
      await ops.rm(parent, { recursive: false });
    } catch {
      break;
    }
    parent = path.dirname(parent);
  }
};

/**
 * 跨设备移动文件，复制成功后删除源文件
 * @param source 源文件
 * @param destination 目标文件
 * @param ops 文件系统操作
 */
const moveByCopy = async (
  source: string,
  destination: string,
  ops: FileDeletionOps,
): Promise<void> => {
  try {
    await ops.copyFile(source, destination, constants.COPYFILE_EXCL);
  } catch (error) {
    await ops.rm(destination, { force: true }).catch(() => undefined);
    throw error;
  }
  try {
    await ops.unlink(source);
  } catch (error) {
    // 复制成功后源文件未删除时回滚目标，保持原文件可用
    await ops.rm(destination, { force: true }).catch(() => undefined);
    throw new Error(
      `跨设备移动失败：无法删除原文件：${readErrorMessage(error, source)}`,
    );
  }
};

/**
 * 将文件移入回收站
 * @param source 源文件真实路径
 * @param root 任务目录真实路径
 * @param targetDir 任务回收站子目录
 * @param ops 文件系统操作
 * @returns 目标文件路径
 */
const moveIntoTrash = async (
  source: string,
  root: string,
  targetDir: string,
  ops: FileDeletionOps,
): Promise<void> => {
  const relativePath = path.relative(root, source);
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error('源文件不在任务目录内');
  }
  const destination = await resolveUniqueDestination(
    targetDir,
    relativePath,
    ops,
  );
  await ops.mkdir(path.dirname(destination), { recursive: true });
  try {
    await ops.rename(source, destination);
  } catch (error) {
    if (readErrorCode(error) !== 'EXDEV') {
      throw error;
    }
    // 跨文件系统时降级为复制后删除，失败时保留源文件
    await moveByCopy(source, destination, ops);
  }
};

/**
 * 删除或回收任务目录内的文件
 * @param input 删除入参
 * @returns 删除结果
 */
export const deleteTaskFiles = async (
  input: DeleteTaskFilesInput,
): Promise<DeleteTaskFilesResult> => {
  assertFileDeletionPolicy(input.policy);
  const ops: FileDeletionOps = {
    ...DEFAULT_FILE_DELETION_OPS,
    ...input.ops,
  };
  const now = input.now ?? new Date();
  const trashMode = input.policy.mode === 'trash';
  const result: DeleteTaskFilesResult = {
    removed: 0,
    trashed: 0,
    failed: 0,
    error: '',
    trashTargetDir: '',
  };

  let trashRoot = '';
  if (trashMode) {
    try {
      trashRoot = await prepareTrashRoot(input.policy.trashDir, ops);
    } catch (error) {
      result.failed = input.filePaths.length;
      result.error = readErrorMessage(error, '回收站目录不可用');
      return result;
    }
  }

  for (const filePath of input.filePaths) {
    let source = '';
    try {
      source = await resolveSourceFile(input.root, filePath, ops);
    } catch (error) {
      result.failed += 1;
      result.error ||= readErrorMessage(error, '读取文件信息失败');
      continue;
    }
    if (!source) {
      continue;
    }

    try {
      if (trashMode) {
        if (!result.trashTargetDir) {
          result.trashTargetDir = await createTrashTargetDir({
            trashRoot,
            gid: input.gid,
            now,
            ops,
          });
        }
        await moveIntoTrash(source, input.root, result.trashTargetDir, ops);
        result.trashed += 1;
      } else {
        await ops.rm(source, { force: true });
      }
      result.removed += 1;
    } catch (error) {
      result.failed += 1;
      result.error ||= readErrorMessage(
        error,
        trashMode ? '移入回收站失败' : '删除文件失败',
      );
      continue;
    }

    await cleanupEmptyParents(input.root, source, ops);
  }

  // 全部失败时清理本次创建的空回收站子目录
  if (trashMode && result.trashTargetDir && result.trashed === 0) {
    await ops
      .rm(result.trashTargetDir, { recursive: true, force: true })
      .catch(() => undefined);
    result.trashTargetDir = '';
  }

  return result;
};
