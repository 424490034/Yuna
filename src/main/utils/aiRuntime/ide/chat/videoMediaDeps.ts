/**
 * videoMediaDeps — 视频媒体服务的外部命令与文件依赖。
 *
 * 职责：ffmpeg/ffprobe 运行时视图、带超时的命令执行、临时目录与文件读取，
 * 便于服务层通过注入替身做边界测试。
 */

import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { getFfmpegPath } from '../../../node/ffmpeg';

/** 外部工具运行时视图 */
export interface VideoRuntimeView {
  /** ffmpeg 可执行文件路径（不可用为 null） */
  ffmpegPath: string | null;
  /** ffprobe 可执行文件路径（不可用为 null） */
  ffprobePath: string | null;
  /** 是否检测到 ffmpeg */
  available: boolean;
  /** 执行环境变量 */
  ffmpegEnv?: NodeJS.ProcessEnv;
}

/** 外部命令结果 */
export interface VideoCommandResult {
  /** 退出码 */
  code: number;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
}

/** 视频媒体服务依赖（测试可注入外部工具边界） */
export interface VideoMediaDeps {
  /** 解析 ffmpeg/ffprobe 运行时 */
  resolveRuntime: () => VideoRuntimeView;
  /** 执行外部命令 */
  runCommand: (
    binary: string,
    args: string[],
    signal?: AbortSignal,
  ) => Promise<VideoCommandResult>;
  /** 创建临时目录 */
  makeTempDir: () => Promise<string>;
  /** 删除临时目录 */
  removeTempDir: (dir: string) => Promise<void>;
  /** 读取输出文件 */
  readFile: (file: string) => Promise<Buffer>;
  /** 读取文件字节数，缺失返回 null */
  statSize: (file: string) => Promise<number | null>;
}

/** 单条外部命令超时（毫秒） */
export const VIDEO_COMMAND_TIMEOUT_MS = 30_000;

/** 执行外部命令（带超时与取消信号） */
function execCommand(
  binary: string,
  args: string[],
  signal?: AbortSignal,
): Promise<VideoCommandResult> {
  return new Promise((resolve, reject) => {
    execFile(
      binary,
      args,
      {
        env: getFfmpegPath().ffmpegEnv,
        maxBuffer: 4 * 1024 * 1024,
        timeout: VIDEO_COMMAND_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      },
      (error, stdout, stderr) => {
        if (error && typeof error.code === 'string') {
          reject(error);
          return;
        }
        const code = error && typeof error.code === 'number' ? error.code : error ? 1 : 0;
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });
}

/** 缺省依赖（真实 ffmpeg 与临时文件系统） */
export const DEFAULT_VIDEO_MEDIA_DEPS: VideoMediaDeps = {
  resolveRuntime: () => {
    const runtime = getFfmpegPath();
    return {
      ffmpegPath: runtime.available ? runtime.ffmpegPath : null,
      ffprobePath: runtime.ffprobePath,
      available: runtime.available,
      ffmpegEnv: runtime.ffmpegEnv,
    };
  },
  runCommand: execCommand,
  makeTempDir: () => fs.mkdtemp(path.join(os.tmpdir(), 'yuna-video-sheet-')),
  removeTempDir: (dir) => fs.rm(dir, { recursive: true, force: true }),
  readFile: (file) => fs.readFile(file),
  statSize: async (file) => {
    try {
      const stat = await fs.stat(file);
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  },
};

/** 判断异常是否为取消信号触发 */
export function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === 'AbortError') {
    return true;
  }
  const code = (error as { code?: unknown }).code;
  return code === 'ABORT_ERR';
}
