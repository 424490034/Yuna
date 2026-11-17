import path from 'node:path';
import { PluginFfmpegManager } from './ffmpegManager';

/** 管理器单例集合 */
const managers = new Map<string, PluginFfmpegManager>();

/**
 * 读取共享 FFmpeg 管理器
 * @param baseDir 插件数据根目录
 * @returns 管理器
 */
export const getPluginFfmpegManager = (
  baseDir: string,
): PluginFfmpegManager => {
  const key = path.resolve(baseDir);
  let manager = managers.get(key);
  if (!manager) {
    manager = new PluginFfmpegManager({ baseDir: key });
    managers.set(key, manager);
    void manager.cleanupStale().catch(() => undefined);
  }
  return manager;
};

/**
 * 释放共享 FFmpeg 管理器
 * @param baseDir 插件数据根目录
 */
export const disposePluginFfmpegManager = (baseDir: string): void => {
  const key = path.resolve(baseDir);
  const manager = managers.get(key);
  managers.delete(key);
  manager?.dispose();
};

/** 重置共享管理器，仅用于测试 */
export const resetPluginFfmpegManagers = (): void => {
  managers.forEach((manager) => manager.dispose());
  managers.clear();
};
