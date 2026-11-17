import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FfmpegRuntime } from '../../../../node/ffmpegResolver';
import {
  createFsStorage,
  type PluginFsStorage,
} from '../../../fsStorage/fsStorage';
import { resolvePluginFsRoot } from '../../../dataPaths';
import { PluginFfmpegManager } from '../../ffmpegManager';
import type {
  DownloadPluginFfmpegApi,
  DownloadPluginFfmpegScope,
} from '../../ffmpegTypes';
import {
  createFakeFfmpegSpawner,
  type FakeFfmpegSpawner,
} from './fakeFfmpeg';

/** 测试环境 */
export interface FfmpegTestEnvironment {
  /** 插件数据根目录 */
  baseDir: string;
  /** 文件存储根目录 */
  storageRoot: string;
  /** 文件存储 */
  storage: PluginFsStorage;
  /** 子进程控制器 */
  spawner: FakeFfmpegSpawner;
  /** FFmpeg 管理器 */
  manager: PluginFfmpegManager;
  /** 清理环境 */
  cleanup(): Promise<void>;
}

/** 创建运行时快照 */
const createRuntime = (): FfmpegRuntime => ({
  ffmpegPath: '/fake/ffmpeg',
  ffprobePath: null,
  available: true,
  source: 'env',
});

/**
 * 创建测试环境
 * @param quotaBytes 存储配额
 * @returns 测试环境
 */
export const createFfmpegTestEnvironment = async (
  quotaBytes = 1024 * 1024,
): Promise<FfmpegTestEnvironment> => {
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-ffmpeg-'));
  const storageRoot = resolvePluginFsRoot(baseDir, 'demo.ffmpeg');
  const storage = createFsStorage({ root: storageRoot, quotaBytes });
  const spawner = createFakeFfmpegSpawner();
  const manager = new PluginFfmpegManager({
    baseDir,
    spawnFn: spawner.spawnFn,
    resolveRuntime: createRuntime,
  });
  await storage.write('input.mp4', 'video-input');
  return {
    baseDir,
    storageRoot,
    storage,
    spawner,
    manager,
    cleanup: async () => {
      manager.dispose();
      await fsp.rm(baseDir, { recursive: true, force: true });
    },
  };
};

/**
 * 创建插件会话
 * @param env 测试环境
 * @param scope 调用范围
 * @returns FFmpeg 能力
 */
export const createTestSession = (
  env: FfmpegTestEnvironment,
  scope: DownloadPluginFfmpegScope = { mode: 'command' },
): DownloadPluginFfmpegApi =>
  env.manager.createSession({
    pluginId: 'demo.ffmpeg',
    storage: env.storage,
    storageRoot: env.storageRoot,
    scope,
  });
