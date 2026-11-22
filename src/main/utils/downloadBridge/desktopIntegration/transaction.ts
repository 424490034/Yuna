import { writeDesktopIntegrationState } from './state';
import type { DesktopIntegrationIo } from './types';

/** 文件快照 */
export interface FileSnapshot {
  /** 文件路径 */
  path: string;
  /** 是否存在 */
  existed: boolean;
  /** 原始内容 */
  data: Buffer | null;
}

/** 写入文件项 */
export interface WriteEntry {
  /** 文件路径 */
  path: string;
  /** 文件内容 */
  data: Buffer | string;
}

/**
 * 创建文件快照
 * @param io 文件读写实现
 * @param target 文件路径
 * @returns 快照
 */
export const createSnapshot = async (
  io: DesktopIntegrationIo,
  target: string,
): Promise<FileSnapshot> => {
  if (!io.exists(target)) {
    return { path: target, existed: false, data: null };
  }
  try {
    return { path: target, existed: true, data: await io.readFile(target) };
  } catch {
    return { path: target, existed: true, data: null };
  }
};

/**
 * 检查非本项目文件，避免覆盖
 * @param io 文件读写实现
 * @param stateFiles 已登记文件
 * @param target 目标文件
 * @param managed 是否为托管文件
 * @returns 是否存在冲突
 */
export const hasForeignFile = (
  io: DesktopIntegrationIo,
  stateFiles: string[],
  target: string,
  managed: boolean,
): boolean =>
  io.exists(target) && !managed && !stateFiles.includes(target);

/**
 * 读取已存在的桌面入口内容
 * @param io 文件读写实现
 * @param target 桌面入口路径
 * @returns 桌面入口内容
 */
export const readDesktopContent = async (
  io: DesktopIntegrationIo,
  target: string,
): Promise<string | null> => {
  if (!io.exists(target)) {
    return null;
  }
  try {
    return (await io.readFile(target)).toString('utf8');
  } catch {
    return null;
  }
};

/**
 * 恢复文件快照
 * @param io 文件读写实现
 * @param snapshots 快照列表
 */
export const restoreSnapshots = async (
  io: DesktopIntegrationIo,
  snapshots: FileSnapshot[],
): Promise<void> => {
  for (const snapshot of [...snapshots].reverse()) {
    try {
      if (snapshot.existed && snapshot.data !== null) {
        await io.writeFile(snapshot.path, snapshot.data);
      } else if (!snapshot.existed && io.exists(snapshot.path)) {
        await io.remove(snapshot.path);
      }
    } catch {
      // info 回滚失败时保留可恢复的原始状态，交由状态提示
    }
  }
};

/**
 * 写入托管文件并在失败时回滚
 * @param params 写入参数
 * @returns 文件快照
 */
export const applyManagedFiles = async (params: {
  /** 文件读写实现 */
  io: DesktopIntegrationIo;
  /** 状态文件路径 */
  statePath: string;
  /** 已有状态文件 */
  stateFiles: string[];
  /** 待写入文件 */
  entries: WriteEntry[];
}): Promise<FileSnapshot[]> => {
  const { io, statePath, stateFiles, entries } = params;
  const snapshots: FileSnapshot[] = [];
  for (const entry of entries) {
    snapshots.push(await createSnapshot(io, entry.path));
  }
  snapshots.push(await createSnapshot(io, statePath));
  try {
    for (const entry of entries) {
      await io.writeFile(entry.path, entry.data);
    }
    await writeDesktopIntegrationState(
      io,
      statePath,
      [...stateFiles, ...entries.map((entry) => entry.path)],
    );
    return snapshots;
  } catch (error) {
    await restoreSnapshots(io, snapshots);
    throw error;
  }
};
