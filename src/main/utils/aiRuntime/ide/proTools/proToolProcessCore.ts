/**
 * proToolProcessCore — 专业工具单进程执行核心
 *
 * 以可执行文件加参数数组直接 spawn，不经过 shell；
 * 负责超时、取消、输出封顶、退出码收集、二进制输出与清理。
 */

import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import {
  PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES,
  PRO_TOOL_DEFAULT_TIMEOUT_MS,
  normalizePositive,
  type ProToolRunOptions,
  type ProToolRunResult,
} from './proToolRunnerTypes';

/** 终止后强制杀进程的宽限期（毫秒） */
const PRO_TOOL_KILL_GRACE_MS = 100;

/** 执行一次专业工具进程并返回结构化结果 */
export function executeProTool(options: ProToolRunOptions): Promise<ProToolRunResult> {
  const startedAt = Date.now();
  const timeoutMs = normalizePositive(options.timeoutMs, PRO_TOOL_DEFAULT_TIMEOUT_MS);
  const maxOutputBytes = normalizePositive(options.maxOutputBytes, PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES);
  const stdoutChunks: Buffer[] = [];
  const stderrChunks: Buffer[] = [];
  let totalBytes = 0;
  let timedOut = false;
  let cancelled = false;
  let outputLimitExceeded = false;
  let terminating = false;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  return new Promise<ProToolRunResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(options.command, options.args ? [...options.args] : [], {
        cwd: options.cwd,
        env: options.env ? { ...options.env } : undefined,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({
        ok: false,
        exitCode: null,
        signal: null,
        timedOut,
        cancelled,
        outputLimitExceeded,
        stdout: Buffer.alloc(0),
        stderr: Buffer.alloc(0),
        totalOutputBytes: 0,
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    const stdout = child.stdout as Readable;
    const stderr = child.stderr as Readable;

    // 终止进程并在宽限期后强制补刀
    const terminate = (): void => {
      if (settled || terminating) {
        return;
      }
      terminating = true;
      if (child.exitCode !== null || child.signalCode !== null) {
        return;
      }
      child.kill();
      const forceTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL');
        }
      }, PRO_TOOL_KILL_GRACE_MS);
      forceTimer.unref?.();
    };

    // 取消回调
    const onAbort = (): void => {
      cancelled = true;
      terminate();
    };

    // 结束运行并清理定时器与取消监听
    const finish = (overrides: Partial<ProToolRunResult>): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      options.signal?.removeEventListener('abort', onAbort);
      resolve({
        ok: false,
        exitCode: null,
        signal: null,
        timedOut,
        cancelled,
        outputLimitExceeded,
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks),
        totalOutputBytes: totalBytes,
        durationMs: Date.now() - startedAt,
        error: null,
        ...overrides,
      });
    };

    // 追加输出字节，超限立即封顶并终止进程
    const appendChunk = (target: Buffer[], chunk: Buffer): void => {
      if (settled) {
        return;
      }
      const remaining = maxOutputBytes - totalBytes;
      if (remaining <= 0) {
        outputLimitExceeded = true;
        terminate();
        return;
      }
      const accepted = chunk.length <= remaining ? chunk : chunk.subarray(0, remaining);
      if (accepted.length > 0) {
        target.push(accepted);
        totalBytes += accepted.length;
      }
      if (chunk.length > remaining) {
        outputLimitExceeded = true;
        terminate();
      }
    };

    stdout.on('data', (chunk: Buffer) => appendChunk(stdoutChunks, chunk));
    stderr.on('data', (chunk: Buffer) => appendChunk(stderrChunks, chunk));
    child.on('error', (error: Error) => finish({ error: error.message }));
    child.on('close', (code: number | null, signal: string | null) => {
      let error: string | null = null;
      if (timedOut) {
        error = `执行超时（${timeoutMs}ms）`;
      } else if (cancelled) {
        error = '执行已取消';
      } else if (outputLimitExceeded) {
        error = `输出超过上限（${maxOutputBytes} 字节）`;
      } else if (code !== 0) {
        error = `退出码 ${code ?? -1}`;
      }
      const ok = !timedOut && !cancelled && !outputLimitExceeded && code === 0;
      finish({ exitCode: code, signal, ok, error });
    });

    timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);

    if (options.signal?.aborted) {
      onAbort();
    } else {
      options.signal?.addEventListener('abort', onAbort, { once: true });
    }
  });
}
