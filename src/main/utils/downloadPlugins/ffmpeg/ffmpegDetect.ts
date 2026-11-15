import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  resolveFfmpegRuntime,
  type FfmpegRuntime,
} from '../../node/ffmpegResolver';

/** 版本探测超时（毫秒） */
const VERSION_TIMEOUT_MS = 5000;

/** 版本输出上限 */
const VERSION_OUTPUT_CAP = 64 * 1024;

/** 版本正则 */
const VERSION_PATTERN = /ffmpeg version (\S+)/;

/** 运行时检测结果 */
export interface FfmpegDetection {
  /** 是否可用 */
  available: boolean;
  /** 二进制路径 */
  binaryPath?: string;
  /** 版本 */
  version?: string;
}

/** 运行时检测参数 */
export interface FfmpegDetectOptions {
  /** 运行时解析函数 */
  resolveRuntime?: () => FfmpegRuntime;
  /** 子进程创建函数 */
  spawnFn?: typeof spawn;
  /** 版本探测超时 */
  versionTimeoutMs?: number;
}

/**
 * 探测 FFmpeg 版本
 * @param binaryPath 二进制路径
 * @param spawnFn 子进程创建函数
 * @param timeoutMs 超时
 * @returns 版本号
 */
export const probeFfmpegVersion = (
  binaryPath: string,
  spawnFn: typeof spawn = spawn,
  timeoutMs = VERSION_TIMEOUT_MS,
): Promise<string | undefined> => {
  let proc: ChildProcess;
  try {
    proc = spawnFn(binaryPath, ['-version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch {
    return Promise.resolve(undefined);
  }
  return new Promise<string | undefined>((resolve) => {
    let settled = false;
    let output = '';
    /** 结束探测 */
    const finish = (version?: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(version);
    };
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        /* 进程可能已经退出 */
      }
      finish(undefined);
    }, timeoutMs);
    timer.unref?.();
    const append = (chunk: Buffer | string): void => {
      if (output.length < VERSION_OUTPUT_CAP) {
        output = (output + chunk.toString()).slice(0, VERSION_OUTPUT_CAP);
      }
    };
    proc.stdout?.on('data', append);
    proc.stderr?.on('data', append);
    proc.once('error', () => finish(undefined));
    proc.once('close', () => {
      const match = VERSION_PATTERN.exec(output);
      finish(match ? match[1] : undefined);
    });
  });
};

/**
 * 检测 FFmpeg 运行时
 * @param options 检测参数
 * @returns 检测结果
 */
export const detectFfmpeg = async (
  options: FfmpegDetectOptions = {},
): Promise<FfmpegDetection> => {
  const runtime = (options.resolveRuntime ?? resolveFfmpegRuntime)();
  if (!runtime.ffmpegPath) {
    return { available: false };
  }
  const version = await probeFfmpegVersion(
    runtime.ffmpegPath,
    options.spawnFn,
    options.versionTimeoutMs,
  );
  return {
    available: true,
    binaryPath: runtime.ffmpegPath,
    version,
  };
};
