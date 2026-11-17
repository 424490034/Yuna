import { randomUUID } from 'node:crypto';
import type { spawn as spawnType } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { resolveStorageWritePath } from '../fsStorage/pathSandbox';
import {
  buildProbeArgs,
  readTimeoutMs,
} from './ffmpegArgs';
import type { FfmpegSessionContext } from './ffmpegContext';
import {
  resolveStorageInputPath,
  resolveTaskInputPath,
  validateOutputPath,
  type FfmpegOutputKind,
} from './ffmpegPaths';
import { parseMediaInfo } from './ffmpegProcess';
import { startFfmpegRun } from './ffmpegRunner';
import { handleRunExit } from './ffmpegSettle';
import type { FfmpegOperationStore } from './ffmpegStore';
import {
  FfmpegError,
  type FfmpegMediaInfo,
  type FfmpegOperationStart,
} from './ffmpegTypes';

/** 探测超时（毫秒） */
const PROBE_TIMEOUT_MS = 30_000;

/** 启动操作请求 */
export interface FfmpegStartRequest {
  /** 输入路径 */
  inputs: string[];
  /** 输出路径 */
  output: string;
  /** 输出类型 */
  outputKind: FfmpegOutputKind;
  /** 操作超时 */
  timeoutMs?: number;
  /** 参数构造 */
  build: (inputs: string[], output: string) => string[];
}

/** 操作依赖 */
export interface FfmpegOperationDeps {
  /** 子进程创建函数 */
  spawnFn: typeof spawnType;
  /** 操作登记表 */
  store: FfmpegOperationStore;
  /** 读取二进制路径 */
  requireBinary: () => Promise<string>;
}

/**
 * 转换未知错误
 * @param error 原始错误
 * @param fallbackCode 兜底错误码
 * @returns FFmpeg 错误
 */
const toFfmpegError = (
  error: unknown,
  fallbackCode: string,
): FfmpegError => {
  if (error instanceof FfmpegError) {
    return error;
  }
  return new FfmpegError(
    fallbackCode,
    error instanceof Error ? error.message : String(error),
  );
};

/**
 * 解析输入路径
 * @param context 会话上下文
 * @param input 输入路径
 * @returns 真实路径
 */
const resolveInput = (
  context: FfmpegSessionContext,
  input: string,
): Promise<string> =>
  context.scope.mode === 'command'
    ? resolveStorageInputPath(context.storageRoot, input)
    : resolveTaskInputPath(input, context.scope.allowedInputPaths ?? []);

/**
 * 校验并准备输出路径
 * @param context 会话上下文
 * @param output 输出路径
 * @param kind 输出类型
 * @returns 输出路径信息
 */
const prepareOutput = async (
  context: FfmpegSessionContext,
  output: string,
  kind: FfmpegOutputKind,
): Promise<{ outputPath: string; absolutePath: string }> => {
  const outputPath = validateOutputPath(output, kind);
  try {
    if (await context.storage.exists(outputPath)) {
      throw new FfmpegError(
        'plugin.ffmpeg.output_exists',
        '输出文件已存在，禁止覆盖',
      );
    }
    const usage = await context.storage.usage();
    if (usage.bytes >= usage.quotaBytes) {
      throw new FfmpegError(
        'plugin.ffmpeg.quota_exceeded',
        '插件存储配额已用尽',
      );
    }
    await context.storage.mkdir(path.posix.dirname(outputPath));
    const absolutePath = await resolveStorageWritePath(
      context.storageRoot,
      outputPath,
    );
    await fsp.mkdir(path.dirname(absolutePath), {
      recursive: true,
      mode: 0o700,
    });
    return { outputPath, absolutePath };
  } catch (error) {
    throw toFfmpegError(error, 'plugin.ffmpeg.output_invalid');
  }
};

/**
 * 启动 FFmpeg 长操作
 * @param context 会话上下文
 * @param request 启动请求
 * @param deps 操作依赖
 * @returns 操作标识
 */
export const startOperation = async (
  context: FfmpegSessionContext,
  request: FfmpegStartRequest,
  deps: FfmpegOperationDeps,
): Promise<FfmpegOperationStart> => {
  const binaryPath = await deps.requireBinary();
  const inputs = await Promise.all(
    request.inputs.map((input) => resolveInput(context, input)),
  );
  const output = await prepareOutput(
    context,
    request.output,
    request.outputKind,
  );
  const timeoutMs = readTimeoutMs(request.timeoutMs);
  deps.store.ensureCapacity(context.pluginId);
  deps.store.reserve(context.pluginId);
  let argv: string[];
  try {
    argv = request.build(inputs, output.absolutePath);
  } catch (error) {
    deps.store.release(context.pluginId);
    throw toFfmpegError(error, 'plugin.ffmpeg.invalid_argument');
  }
  const record = deps.store.create({
    id: randomUUID(),
    pluginId: context.pluginId,
    taskId: context.scope.taskId,
    outputPath: output.outputPath,
    storage: context.storage,
  });
  record.run = startFfmpegRun({
    binaryPath,
    argv,
    timeoutMs,
    spawnFn: deps.spawnFn,
    onProgress: (progress) => {
      record.progress = progress;
    },
    onExit: (result) => {
      deps.store.release(record.pluginId);
      handleRunExit(context, record, result);
    },
  });
  return { id: record.id };
};

/**
 * 探测媒体信息
 * @param context 会话上下文
 * @param input 输入路径
 * @param deps 操作依赖
 * @returns 媒体信息
 */
export const probeInput = async (
  context: FfmpegSessionContext,
  input: string,
  deps: FfmpegOperationDeps,
): Promise<FfmpegMediaInfo> => {
  const binaryPath = await deps.requireBinary();
  const target = await resolveInput(context, input);
  const argv = buildProbeArgs(target);
  return new Promise<FfmpegMediaInfo>((resolve, reject) => {
    startFfmpegRun({
      binaryPath,
      argv,
      timeoutMs: PROBE_TIMEOUT_MS,
      spawnFn: deps.spawnFn,
      onExit: (result) => {
        if (result.timedOut) {
          reject(
            new FfmpegError('plugin.ffmpeg.probe_timeout', 'FFmpeg 探测超时'),
          );
          return;
        }
        if (result.spawnError) {
          reject(
            new FfmpegError(
              'plugin.ffmpeg.spawn_error',
              `FFmpeg 启动失败：${result.spawnError}`,
            ),
          );
          return;
        }
        resolve(parseMediaInfo(result.stderr));
      },
    });
  });
};
