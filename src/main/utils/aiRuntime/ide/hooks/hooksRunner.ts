/**
 * 钩子子进程执行器：按平台 shell 解释命令，超时/中止时结束进程。
 *
 * 口径：
 * - Windows 走 `cmd.exe /d /s /c`，其余平台走 `/bin/sh -c`；
 * - stdout/stderr 各自截断到上限，防异常输出撑爆内存；
 * - 超时与中止均结束进程并返回 `timedOut` 标记。
 */

import { spawn } from 'node:child_process';
import type { HookExecOutcome, HookExecRequest, HookExecutor } from './hooksRunCore';

/** 单路输出上限（字节） */
export const HOOK_OUTPUT_LIMIT_BYTES = 64 * 1024;

/**
 * 创建子进程执行器
 *
 * @returns 钩子执行器
 */
export function createChildProcessHookExecutor(): HookExecutor {
  return async (request: HookExecRequest): Promise<HookExecOutcome> => {
    const isWindows = process.platform === 'win32';
    const shellCommand = isWindows ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh';
    // info Windows 下命令整体再加一层引号：cmd /s /c 只剥离最外层引号，
    // info 否则命令里自带的引号（如带空格的可执行文件路径）会被错误拆分
    const shellArgs = isWindows
      ? ['/d', '/s', '/c', `"${request.command}"`]
      : ['-c', request.command];
    return new Promise<HookExecOutcome>((resolve) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let settled = false;
      const child = spawn(shellCommand, shellArgs, {
        cwd: request.cwd,
        windowsHide: true,
        // info Windows 下命令原文交给 cmd 解释：Node 的默认参数转义会破坏命令内引号
        windowsVerbatimArguments: isWindows,
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      /** 结束子进程（Windows 需连子进程树一起结束） */
      const killProcessTree = (): void => {
        if (isWindows && child.pid) {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          });
          return;
        }
        child.kill('SIGKILL');
      };

      /** 结算一次并清理计时器与中止监听 */
      const settle = (exitCode: number): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', onAbort);
        resolve({ stdout, stderr, exitCode, timedOut });
      };

      /** 中止时结束子进程 */
      const onAbort = (): void => {
        killProcessTree();
      };

      const timer = setTimeout(() => {
        timedOut = true;
        killProcessTree();
      }, request.timeoutMs);

      if (request.signal?.aborted) {
        timedOut = true;
        killProcessTree();
      } else {
        request.signal?.addEventListener('abort', onAbort, { once: true });
      }

      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < HOOK_OUTPUT_LIMIT_BYTES) {
          stdout += chunk.toString('utf8');
        }
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < HOOK_OUTPUT_LIMIT_BYTES) {
          stderr += chunk.toString('utf8');
        }
      });
      child.on('error', (error) => {
        stderr += error instanceof Error ? error.message : String(error);
        settle(1);
      });
      child.on('close', (code) => {
        settle(timedOut ? -1 : (code ?? 1));
      });
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(request.stdin);
    });
  };
}
