import { readdirSync, rmSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  resolvePluginDataRoot,
  resolvePluginFsRoot,
} from '../dataPaths';
import type { PluginFsStorage } from '../fsStorage/fsStorage';
import type { FfmpegOperationState } from './ffmpegTypes';

/** FFmpeg 临时目录名 */
export const FFMPEG_TEMP_DIR = 'ffmpeg-tmp';

/** 过期临时目录保留时长（24 小时） */
export const STALE_TEMP_MS = 24 * 60 * 60_000;

/**
 * 读取插件 FFmpeg 临时目录
 * @param baseDir 插件数据根目录
 * @param pluginId 插件标识
 * @returns 临时目录绝对路径
 */
export const resolvePluginTempRoot = (
  baseDir: string,
  pluginId: string,
): string => path.join(resolvePluginFsRoot(baseDir, pluginId), FFMPEG_TEMP_DIR);

/**
 * 清理单个插件的临时目录
 * @param baseDir 插件数据根目录
 * @param pluginId 插件标识
 */
export const cleanupPluginTemp = async (
  baseDir: string,
  pluginId: string,
): Promise<void> => {
  await fsp
    .rm(resolvePluginTempRoot(baseDir, pluginId), {
      recursive: true,
      force: true,
    })
    .catch(() => undefined);
};

/**
 * 同步清理单个插件临时目录，供进程退出使用
 * @param baseDir 插件数据根目录
 * @param pluginId 插件标识
 */
export const cleanupPluginTempSync = (
  baseDir: string,
  pluginId: string,
): void => {
  try {
    rmSync(resolvePluginTempRoot(baseDir, pluginId), {
      recursive: true,
      force: true,
    });
  } catch {
    /* 退出阶段忽略清理失败 */
  }
};

/**
 * 列出已安装插件标识
 * @param baseDir 插件数据根目录
 * @returns 插件标识列表
 */
const listPluginIds = async (baseDir: string): Promise<string[]> => {
  try {
    const entries = await fsp.readdir(resolvePluginDataRoot(baseDir), {
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
};

/**
 * 清理所有插件临时目录
 * @param baseDir 插件数据根目录
 */
export const cleanupAllPluginTemps = async (baseDir: string): Promise<void> => {
  const pluginIds = await listPluginIds(baseDir);
  await Promise.all(pluginIds.map((id) => cleanupPluginTemp(baseDir, id)));
};

/**
 * 同步清理所有插件临时目录
 * @param baseDir 插件数据根目录
 */
export const cleanupAllPluginTempsSync = (baseDir: string): void => {
  try {
    const entries = readdirSync(resolvePluginDataRoot(baseDir), {
      withFileTypes: true,
    });
    entries
      .filter((entry) => entry.isDirectory())
      .forEach((entry) => cleanupPluginTempSync(baseDir, entry.name));
  } catch {
    /* 退出阶段忽略清理失败 */
  }
};

/** 任务产物记录 */
export interface FfmpegArtifactRecord {
  /** 插件标识 */
  pluginId: string;
  /** 任务标识 */
  taskId?: string;
  /** 输出路径 */
  outputPath: string;
  /** 操作状态 */
  state: FfmpegOperationState;
  /** 文件存储 */
  storage: PluginFsStorage;
}

/**
 * 清理任务产物，必要时移除插件临时目录
 * @param baseDir 插件数据根目录
 * @param taskId 任务标识
 * @param pluginIds 相关插件
 * @param records 任务记录
 * @param allRecords 全部记录
 */
export const cleanupTaskArtifacts = async (
  baseDir: string,
  taskId: string,
  pluginIds: string[],
  records: FfmpegArtifactRecord[],
  allRecords: FfmpegArtifactRecord[],
): Promise<void> => {
  await Promise.all(
    pluginIds.map(async (pluginId) => {
      await Promise.all(
        records
          .filter((record) => record.pluginId === pluginId)
          .map((record) =>
            record.storage.delete(record.outputPath).catch(() => false),
          ),
      );
      const hasOtherOutput = allRecords.some(
        (record) =>
          record.pluginId === pluginId &&
          record.taskId !== taskId &&
          (record.state === 'running' || record.state === 'completed'),
      );
      if (!hasOtherOutput) {
        await cleanupPluginTemp(baseDir, pluginId);
      }
    }),
  );
};

/**
 * 清理过期临时目录
 * @param baseDir 插件数据根目录
 * @param maxAgeMs 最大保留时长
 */
export const cleanupStalePluginTemps = async (
  baseDir: string,
  maxAgeMs = STALE_TEMP_MS,
): Promise<void> => {
  const now = Date.now();
  const pluginIds = await listPluginIds(baseDir);
  await Promise.all(
    pluginIds.map(async (pluginId) => {
      const root = resolvePluginTempRoot(baseDir, pluginId);
      let entries: string[];
      try {
        entries = await fsp.readdir(root);
      } catch {
        return;
      }
      await Promise.all(
        entries.map(async (name) => {
          const target = path.join(root, name);
          try {
            const stat = await fsp.lstat(target);
            if (now - stat.mtimeMs > maxAgeMs) {
              await fsp.rm(target, { recursive: true, force: true });
            }
          } catch {
            /* 忽略单个条目清理失败 */
          }
        }),
      );
    }),
  );
};
