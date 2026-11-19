import type { ChildProcess } from 'node:child_process';
import type { spawn as nodeSpawn } from 'node:child_process';
import type { FfmpegProgress } from './ffmpegTypes';
import {
  appendStderr,
  parseDurationLine,
  parseProgressLine,
  SIGKILL_GRACE_MS,
  terminateProcessTree,
} from './ffmpegProcess';

/** 运行结果 */
export interface FfmpegRunResult {
  /** 退出码 */
  code: number | null;
  /** 是否超时 */
  timedOut: boolean;
  /** 是否被终止 */
  aborted: boolean;
  /** 捕获的 stderr */
  stderr: string;
  /** 启动错误 */
  spawnError?: string;
}

/** 运行请求 */
export interface FfmpegRunRequest {
  /** 二进制路径 */
  binaryPath: string;
  /** 已校验参数 */
  argv: string[];
  /** 操作超时 */
  timeoutMs: number;
  /** 子进程创建函数 */
  spawnFn: typeof nodeSpawn;
  /** 进度回调 */
  onProgress?: (progress: FfmpegProgress) => void;
  /** 结束回调 */
  onExit: (result: FfmpegRunResult) => void;
}

/** 运行句柄 */
export interface FfmpegRunHandle {
  /** 终止进程 */
  abort(): void;
  /** 强制终止进程树 */
  force(): void;
}

/**
 * 启动受控 FFmpeg 子进程
 * @param request 运行请求
 * @returns 运行句柄
 */
export const startFfmpegRun = (
  request: FfmpegRunRequest,
): FfmpegRunHandle => {
  let proc: ChildProcess;
  try {
    proc = request.spawnFn(request.binaryPath, request.argv, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    queueMicrotask(() =>
      request.onExit({
        code: null,
        timedOut: false,
        aborted: false,
        stderr: '',
        spawnError: message,
      }),
    );
    return { abort: () => undefined, force: () => undefined };
  }

  let settled = false;
  let aborting = false;
  let timedOut = false;
  let stderr = '';
  let lineBuffer = '';
  let durationMs = 0;
  let forceTimer: ReturnType<typeof setTimeout> | undefined;

  /** 清理计时器 */
  const clearTimers = (): void => {
    clearTimeout(timeoutTimer);
    if (forceTimer) {
      clearTimeout(forceTimer);
    }
  };

  /** 结束运行并回调 */
  const finish = (result: FfmpegRunResult): void => {
    if (settled) {
      return;
    }
    settled = true;
    clearTimers();
    try {
      request.onExit(result);
    } catch {
      /* 回调异常不影响进程回收 */
    }
  };

  /** 解析缓冲区剩余进度 */
  const flushProgress = (): void => {
    if (!request.onProgress || lineBuffer.length === 0) {
      return;
    }
    const line = lineBuffer;
    lineBuffer = '';
    const detectedDuration = parseDurationLine(line);
    if (detectedDuration > 0) {
      durationMs = detectedDuration;
    }
    const progress = parseProgressLine(line, durationMs);
    if (progress) {
      request.onProgress(progress);
    }
  };

  /** 终止进程并安排强制结束 */
  const abort = (): void => {
    if (settled || aborting) {
      return;
    }
    aborting = true;
    clearTimeout(timeoutTimer);
    terminateProcessTree(proc, false);
    forceTimer = setTimeout(() => {
      terminateProcessTree(proc, true);
    }, SIGKILL_GRACE_MS);
    forceTimer.unref?.();
  };

  /** 立即强制终止进程树 */
  const force = (): void => {
    if (settled) {
      return;
    }
    aborting = true;
    clearTimers();
    terminateProcessTree(proc, true);
  };

  const timeoutTimer = setTimeout(() => {
    timedOut = true;
    abort();
  }, request.timeoutMs);
  timeoutTimer.unref?.();

  proc.stderr?.on('data', (chunk: Buffer | string) => {
    const text = chunk.toString();
    stderr = appendStderr(stderr, text);
    lineBuffer += text;
    const lines = lineBuffer.split(/[\r\n]/);
    lineBuffer = (lines.pop() ?? '').slice(-8192);
    if (!request.onProgress) {
      return;
    }
    lines.forEach((line) => {
      const detectedDuration = parseDurationLine(line);
      if (detectedDuration > 0) {
        durationMs = detectedDuration;
      }
      const progress = parseProgressLine(line, durationMs);
      if (progress) {
        request.onProgress?.(progress);
      }
    });
  });

  proc.once('error', (error: Error) => {
    flushProgress();
    terminateProcessTree(proc, true);
    finish({
      code: null,
      timedOut,
      aborted: aborting,
      stderr,
      spawnError: error.message,
    });
  });

  proc.once('close', (code: number | null) => {
    flushProgress();
    finish({ code, timedOut, aborted: aborting, stderr });
  });

  return { abort, force };
};
