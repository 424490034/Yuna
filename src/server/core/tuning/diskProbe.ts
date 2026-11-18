import { statfs } from 'node:fs/promises';
import type { DiskSpaceSnapshot } from './types';

/**
 * 探测目标目录所在磁盘的空间
 * @param targetPath 目标目录路径
 * @returns 磁盘空间快照，失败时为 null
 */
export const probeDiskSpace = async (
  targetPath: string,
): Promise<DiskSpaceSnapshot | null> => {
  if (!targetPath) {
    return null;
  }
  try {
    const stats = await statfs(targetPath);
    const totalBytes = stats.blocks * stats.bsize;
    const freeBytes = stats.bavail * stats.bsize;
    if (
      !Number.isFinite(totalBytes) ||
      !Number.isFinite(freeBytes) ||
      totalBytes <= 0
    ) {
      return null;
    }
    const freeRatio = Math.min(1, Math.max(0, freeBytes / totalBytes));
    return {
      path: targetPath,
      totalBytes,
      freeBytes: Math.max(0, freeBytes),
      freeRatio,
    };
  } catch {
    return null;
  }
};
