/**
 * heifDecodeService — HEIC/HEIF/AVIF 外部解码服务层（AG4）。
 *
 * 职责：探测 ffmpeg 版本、按质量档有界解码单帧为 JPEG、清理临时目录；
 * 外部工具缺失或版本过旧时返回可操作降级提示，不静默回退为错误字节。
 */

import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { getFfmpegPath } from '../../../node/ffmpeg';
import {
  buildHeifDecodeArgs,
  HEIF_JPEG_QUALITIES,
  isHeifDecodeSupported,
  parseFfmpegRelease,
  pickHeifDecodeAttempt,
  type FfmpegRelease,
} from './heifDecodeCore';

/** ffmpeg 运行时视图（路径、可用性与环境变量） */
export interface FfmpegRuntimeView {
  /** ffmpeg 可执行文件路径（不可用为 null） */
  ffmpegPath: string | null;
  /** 是否可用 */
  available: boolean;
  /** 执行环境变量 */
  ffmpegEnv?: NodeJS.ProcessEnv;
}

/** 外部命令结果 */
export interface HeifCommandResult {
  /** 退出码 */
  code: number;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
}

/** 解码服务依赖（测试可注入外部工具边界） */
export interface HeifDecodeDeps {
  /** 解析 ffmpeg 运行时 */
  resolveRuntime: () => FfmpegRuntimeView;
  /** 探测 ffmpeg 发布版本（未知返回 null） */
  probeRelease: (binary: string) => Promise<FfmpegRelease | null>;
  /** 执行 ffmpeg 命令 */
  runCommand: (binary: string, args: string[], signal?: AbortSignal) => Promise<HeifCommandResult>;
  /** 创建临时目录 */
  makeTempDir: () => Promise<string>;
  /** 删除临时目录 */
  removeTempDir: (dir: string) => Promise<void>;
  /** 读取输出文件 */
  readFile: (file: string) => Promise<Buffer>;
}

/** 解码入参 */
export interface HeifDecodeInput {
  /** 源文件绝对路径 */
  filePath: string;
  /** 输出 JPEG 体积上限（字节） */
  maxBytes: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 解码失败类别 */
export type HeifDecodeFailureKind =
  | 'ffmpeg-missing'
  | 'ffmpeg-outdated'
  | 'decode-failed'
  | 'too-large';

/** 解码结果 */
export type HeifDecodeResult =
  | {
      ok: true;
      /** 解码后的 JPEG 字节 */
      jpeg: Buffer;
      /** 命中的质量档 */
      quality: number;
    }
  | {
      ok: false;
      /** 失败类别 */
      kind: HeifDecodeFailureKind;
      /** 面向用户的可操作说明 */
      message: string;
    };

/** ffmpeg 版本探测缓存（按二进制路径） */
const releaseCache = new Map<string, Promise<FfmpegRelease | null>>();

/** 命令超时（毫秒） */
const HEIF_COMMAND_TIMEOUT_MS = 30_000;

/** 执行命令（带超时与取消信号） */
function execCommand(
  binary: string,
  args: string[],
  signal?: AbortSignal,
): Promise<HeifCommandResult> {
  return new Promise((resolve, reject) => {
    execFile(
      binary,
      args,
      {
        env: getFfmpegPath().ffmpegEnv,
        maxBuffer: 8 * 1024 * 1024,
        timeout: HEIF_COMMAND_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      },
      (error, stdout, stderr) => {
        if (error && typeof error.code === 'string') {
          reject(error);
          return;
        }
        const code =
          error && typeof error.code === 'number'
            ? error.code
            : error
              ? 1
              : 0;
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });
}

/** 探测版本（进程内缓存，失败按未知处理） */
function probeRelease(binary: string): Promise<FfmpegRelease | null> {
  const cached = releaseCache.get(binary);
  if (cached) {
    return cached;
  }
  const task = execCommand(binary, ['-version'])
    .then((result) => parseFfmpegRelease(result.stdout))
    .catch(() => null);
  releaseCache.set(binary, task);
  return task;
}

/** 缺省依赖（真实 ffmpeg 与临时文件系统） */
const DEFAULT_DEPS: HeifDecodeDeps = {
  resolveRuntime: () => {
    const runtime = getFfmpegPath();
    return {
      ffmpegPath: runtime.available ? runtime.ffmpegPath : null,
      available: runtime.available,
      ffmpegEnv: runtime.ffmpegEnv,
    };
  },
  probeRelease,
  runCommand: execCommand,
  makeTempDir: () => fs.mkdtemp(path.join(os.tmpdir(), 'yuna-heif-')),
  removeTempDir: (dir) => fs.rm(dir, { recursive: true, force: true }),
  readFile: (file) => fs.readFile(file),
};

/** 归一化体积上限（非法值回落 1 字节，保证比较可判定） */
function normalizeMaxBytes(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 1;
}

/** 构造版本过旧提示 */
function outdatedMessage(release: FfmpegRelease): string {
  return (
    `当前 ffmpeg ${release.major}.${release.minor} 无法解码分块 HEIF 图像（相机照片常见）。` +
    '请升级到 ffmpeg 8.1 或更新版本，或先把图片转换为 PNG/JPEG 后重试。'
  );
}

/** 构造缺失 ffmpeg 提示 */
function missingMessage(): string {
  return (
    '无法解码 HEIC/HEIF/AVIF 图片：未检测到 ffmpeg。' +
    '请安装 ffmpeg 8.1 或更新版本并确保其在 PATH 中，或先把图片转换为 PNG/JPEG 后重试。'
  );
}

/**
 * 解码 HEIF 静图为有界 JPEG。
 * @param input 解码入参
 * @param overrides 依赖覆盖（测试注入）
 */
export async function decodeHeifStillToJpeg(
  input: HeifDecodeInput,
  overrides?: Partial<HeifDecodeDeps>,
): Promise<HeifDecodeResult> {
  const deps: HeifDecodeDeps = { ...DEFAULT_DEPS, ...overrides };
  const runtime = deps.resolveRuntime();
  if (!runtime.available || !runtime.ffmpegPath) {
    return { ok: false, kind: 'ffmpeg-missing', message: missingMessage() };
  }
  const binary = runtime.ffmpegPath;
  const release = await deps.probeRelease(binary);
  if (!isHeifDecodeSupported(release)) {
    return {
      ok: false,
      kind: 'ffmpeg-outdated',
      message: outdatedMessage(release as FfmpegRelease),
    };
  }
  const maxBytes = normalizeMaxBytes(input.maxBytes);
  const tempDir = await deps.makeTempDir();
  const outputPath = path.join(tempDir, 'image.jpg');
  const sizes: number[] = [];
  try {
    for (const quality of HEIF_JPEG_QUALITIES) {
      const result = await deps.runCommand(
        binary,
        buildHeifDecodeArgs({ inputPath: input.filePath, outputPath, quality }),
        input.signal,
      );
      if (result.code !== 0) {
        const detail = result.stderr.trim().slice(-300) || `exit ${result.code}`;
        return {
          ok: false,
          kind: 'decode-failed',
          message:
            `HEIC/HEIF/AVIF 解码失败（ffmpeg 退出码 ${result.code}）：${detail}。` +
            '请确认文件未损坏，或先把图片转换为 PNG/JPEG 后重试。',
        };
      }
      const bytes = await deps.readFile(outputPath).catch(() => null);
      if (!bytes || bytes.length === 0) {
        return {
          ok: false,
          kind: 'decode-failed',
          message: 'HEIC/HEIF/AVIF 解码失败：ffmpeg 未写出图片。请先转换为 PNG/JPEG 后重试。',
        };
      }
      sizes.push(bytes.length);
      const picked = pickHeifDecodeAttempt({ sizes, maxBytes });
      if (picked !== null) {
        return { ok: true, jpeg: bytes, quality };
      }
    }
    return {
      ok: false,
      kind: 'too-large',
      message:
        `解码后的 JPEG 仍超过体积上限（${sizes[sizes.length - 1] ?? 0} 字节 > ${maxBytes} 字节）。` +
        '请先缩小图片或转换为更小的 PNG/JPEG 后重试。',
    };
  } finally {
    await deps.removeTempDir(tempDir).catch(() => undefined);
  }
}
