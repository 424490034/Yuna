import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  buildMergeStreamsArgs,
} from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegArgs';
import { assertSafeFfmpegArgs } from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegArgsValidation';
import { startFfmpegRun } from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegRunner';
import { registerTerminableProcess } from '../../utils/processGuard';
import { MediaError } from './errors';
import type {
  MediaDownloadKind,
  MediaFfmpegResult,
  MediaFfmpegRunner,
} from './types';

/** FFmpeg 允许读取的容器格式 */
const FFMPEG_FORMAT_WHITELIST =
  'mov,matroska,webm,avi,mpegts,mpegvideo,mpeg,aac,mp3,flac,ogg,wav,flv';

/** FFmpeg 路径解析结果 */
export interface FfmpegPathResolution {
  /** 二进制路径 */
  path: string | null;
  /** 来源 */
  source: string;
}

/**
 * 判断是否为存在的文件
 * @param candidate 候选路径
 * @returns 是否为存在的文件
 */
const isExistingFile = (candidate: string): boolean => {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
};

/**
 * 在目录列表中查找二进制
 * @param dirs 目录列表
 * @param names 文件名列表
 * @returns 二进制路径或 null
 */
const findInDirs = (
  dirs: readonly string[],
  names: readonly string[],
): string | null => {
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
};

/**
 * 返回系统常见 FFmpeg 目录
 * @param platform 平台
 * @returns 目录列表
 */
const commonDirs = (platform: NodeJS.Platform): string[] => {
  if (platform === 'win32') {
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const localAppData =
      process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    const userProfile = process.env.USERPROFILE ?? os.homedir();
    return [
      'C:\\ffmpeg\\bin',
      path.join(programFiles, 'ffmpeg', 'bin'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
      path.join(userProfile, 'scoop', 'shims'),
    ];
  }
  if (platform === 'darwin') {
    return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  }
  return ['/usr/bin', '/usr/local/bin', '/snap/bin'];
};

/**
 * 解析 Headless FFmpeg 路径
 * 优先级：YUNA_FFMPEG_PATH -> PATH -> 常见安装目录
 * @param options 解析选项
 * @returns 路径与来源
 */
export const resolveHeadlessFfmpegPath = (options?: {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}): FfmpegPathResolution => {
  const env = options?.env ?? process.env;
  const platform = options?.platform ?? process.platform;
  const names =
    platform === 'win32' ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg', 'ffmpeg.exe'];
  const configured = (env.YUNA_FFMPEG_PATH ?? '').trim();
  if (configured && isExistingFile(configured)) {
    return { path: configured, source: 'env' };
  }
  const pathDirs = (env.PATH ?? env.Path ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .filter(Boolean);
  const fromPath = findInDirs(pathDirs, names);
  if (fromPath) {
    return { path: fromPath, source: 'system-path' };
  }
  const fromCommon = findInDirs(commonDirs(platform), names);
  if (fromCommon) {
    return { path: fromCommon, source: 'common-dir' };
  }
  return { path: null, source: 'none' };
};

/**
 * 构建单轨合并参数
 * @param input 输入文件
 * @param output 输出文件
 * @param kind 媒体类型
 * @returns 参数列表
 */
const buildSingleTrackArgs = (
  input: string,
  output: string,
  kind?: MediaDownloadKind,
): string[] => {
  const args = [
    '-nostdin',
    '-protocol_whitelist',
    'file',
    '-format_whitelist',
    FFMPEG_FORMAT_WHITELIST,
    '-i',
    input,
    '-map',
    '0:v?',
    '-map',
    '0:a?',
  ];
  if (kind === 'hls') {
    args.push('-bsf:a', 'aac_adtstoasc');
  }
  args.push('-c', 'copy', '-n', output);
  assertSafeFfmpegArgs(args);
  return args;
};

/**
 * 构建合并参数
 * @param params 合并参数
 * @returns FFmpeg 参数列表
 */
export const buildHeadlessMergeArgs = (params: {
  /** 轨道文件列表，长度 1 或 2 */
  trackPaths: string[];
  /** 输出文件 */
  outputPath: string;
  /** 媒体类型 */
  kind?: MediaDownloadKind;
}): string[] => {
  const { trackPaths, outputPath, kind } = params;
  if (trackPaths.length === 1) {
    return buildSingleTrackArgs(trackPaths[0], outputPath, kind);
  }
  if (trackPaths.length === 2) {
    return buildMergeStreamsArgs(trackPaths[0], trackPaths[1], outputPath);
  }
  throw new MediaError(
    400,
    'MEDIA_UNSUPPORTED',
    '媒体轨道数量不受支持',
    'media-unsupported',
  );
};

/**
 * 创建进程 FFmpeg 执行器
 * @param spawnFn 子进程创建函数
 * @returns FFmpeg 执行器
 */
export const createProcessFfmpegRunner = (
  spawnFn: typeof spawn = spawn,
): MediaFfmpegRunner => ({
  run: (
    args: string[],
    options: {
      binaryPath: string;
      timeoutMs: number;
      signal?: AbortSignal;
    },
  ): Promise<MediaFfmpegResult> =>
    new Promise<MediaFfmpegResult>((resolve, reject) => {
      /** 运行句柄容器 */
      const holder: { handle?: { abort(): void; force(): void } } = {};
      /** 注销子进程登记 */
      let unregister = (): void => undefined;
      /** 清理取消监听 */
      const cleanup = (): void => {
        unregister();
        options.signal?.removeEventListener('abort', onAbort);
      };
      /** 取消回调 */
      const onAbort = (): void => {
        holder.handle?.abort();
      };
      holder.handle = startFfmpegRun({
        binaryPath: options.binaryPath,
        argv: args,
        timeoutMs: options.timeoutMs,
        spawnFn,
        onExit: (result) => {
          cleanup();
          if (result.spawnError) {
            reject(
              new MediaError(
                500,
                'MEDIA_FFMPEG_FAILED',
                `FFmpeg 启动失败：${result.spawnError}`,
                'media-ffmpeg',
              ),
            );
            return;
          }
          if (result.timedOut) {
            reject(
              new MediaError(
                504,
                'MEDIA_FFMPEG_TIMEOUT',
                'FFmpeg 合并超时',
                'media-ffmpeg',
              ),
            );
            return;
          }
          resolve({ code: result.code, stderr: result.stderr });
        },
      });
      unregister = registerTerminableProcess({
        abort: () => holder.handle?.abort(),
        force: () => holder.handle?.force(),
      });
      if (options.signal) {
        if (options.signal.aborted) {
          holder.handle.abort();
        } else {
          options.signal.addEventListener('abort', onAbort, { once: true });
        }
      }
    }),
});
