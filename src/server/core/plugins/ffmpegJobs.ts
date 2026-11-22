import { spawn, type ChildProcess } from 'node:child_process';
import type {
  FfmpegOperationStart,
  FfmpegOperationStatus,
} from '../../../main/utils/downloadPlugins/ffmpeg/ffmpegTypes';
import { registerTerminableProcess } from '../../utils/processGuard';

/** 默认操作超时 */
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

/** 最大标准错误保留长度 */
const MAX_STDERR = 4000;

/** 操作记录 */
interface FfmpegJob {
  /** 子进程 */
  process: ChildProcess;
  /** 当前状态 */
  status: FfmpegOperationStatus;
  /** 错误输出 */
  stderr: string;
  /** 定时器 */
  timer: NodeJS.Timeout | null;
}

/** FFmpeg 操作运行器 */
export interface FfmpegJobRunner {
  /** 启动操作 */
  start(args: string[], output: string, timeoutMs?: number): FfmpegOperationStart;
  /** 读取状态 */
  status(id: string): FfmpegOperationStatus;
  /** 中止操作 */
  abort(id: string): boolean;
}

/**
 * 创建 FFmpeg 操作运行器
 * @param binary FFmpeg 可执行文件
 * @returns 操作运行器
 */
export const createFfmpegJobRunner = (binary: string): FfmpegJobRunner => {
  const jobs = new Map<string, FfmpegJob>();
  return {
    start(args, output, timeoutMs): FfmpegOperationStart {
      const id = `ffmpeg-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const child = spawn(binary, args, { windowsHide: true });
      const unregister = registerTerminableProcess({
        abort: () => {
          child.kill('SIGKILL');
        },
        force: () => {
          child.kill('SIGKILL');
        },
      });
      const job: FfmpegJob = {
        process: child,
        status: { state: 'running' },
        stderr: '',
        timer: null,
      };
      jobs.set(id, job);
      child.stderr?.on('data', (chunk: Buffer) => {
        job.stderr = `${job.stderr}${chunk.toString('utf8')}`.slice(
          -MAX_STDERR,
        );
      });
      const duration = Math.max(
        1000,
        Math.min(DEFAULT_TIMEOUT_MS, timeoutMs ?? DEFAULT_TIMEOUT_MS),
      );
      job.timer = setTimeout(() => {
        child.kill('SIGKILL');
        job.status = {
          state: 'failed',
          error: { code: 'ffmpeg.timeout', message: 'FFmpeg 操作超时' },
        };
      }, duration);
      job.timer.unref?.();
      child.once('error', (error: Error) => {
        unregister();
        if (job.timer) {
          clearTimeout(job.timer);
        }
        job.status = {
          state: 'failed',
          error: { code: 'ffmpeg.spawn_failed', message: error.message },
        };
      });
      child.once('exit', (code) => {
        unregister();
        if (job.timer) {
          clearTimeout(job.timer);
        }
        if (job.status.state !== 'running') {
          return;
        }
        job.status =
          code === 0
            ? { state: 'completed', outputPath: output }
            : {
                state: 'failed',
                error: {
                  code: 'ffmpeg.process_failed',
                  message: job.stderr || `FFmpeg 退出代码 ${code}`,
                },
              };
      });
      return { id };
    },
    status(id): FfmpegOperationStatus {
      const job = jobs.get(id);
      return job
        ? { ...job.status }
        : {
            state: 'failed',
            error: { code: 'ffmpeg.not_found', message: 'FFmpeg 操作不存在' },
          };
    },
    abort(id): boolean {
      const job = jobs.get(id);
      if (!job || job.status.state !== 'running') {
        return false;
      }
      job.process.kill('SIGKILL');
      if (job.timer) {
        clearTimeout(job.timer);
      }
      job.status = {
        state: 'aborted',
        error: { code: 'ffmpeg.aborted', message: 'FFmpeg 操作已终止' },
      };
      return true;
    },
  };
};
