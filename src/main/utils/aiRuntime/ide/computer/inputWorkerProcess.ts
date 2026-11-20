// info 生产输入 worker 进程：以编码脚本拉起常驻 PowerShell，提供 stdin/stdout 行协议桥
// info 强制终止使用 taskkill 杀进程树，避免残留 PowerShell 子进程

import { execFile, spawn } from 'node:child_process';

import { encodePowerShellCommand } from './powershell';
import { INPUT_WORKER_SCRIPT } from './scripts/inputWorker';
import type { InputWorkerProcess } from './inputSupervisorTypes';

/** 创建真实 PowerShell 输入 worker 进程 */
export function spawnPowerShellInputWorker(): InputWorkerProcess {
  const child = spawn(
    'powershell.exe',
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand',
      encodePowerShellCommand(INPUT_WORKER_SCRIPT),
    ],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  return {
    pid: child.pid,
    write(chunk: string): void {
      child.stdin.write(chunk);
    },
    endInput(): void {
      child.stdin.end();
    },
    onStdout(handler: (chunk: string) => void): void {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => handler(chunk));
    },
    onStderr(handler: (chunk: string) => void): void {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => handler(chunk));
    },
    onExit(handler: (code: number | null) => void): void {
      child.on('exit', (code) => handler(code));
      child.on('error', () => handler(null));
    },
    kill(): boolean {
      return child.kill();
    },
  };
}

/** 强制终止进程树 */
export function killProcessTree(pid: number | undefined): Promise<void> {
  if (pid === undefined) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    execFile(
      'taskkill.exe',
      ['/PID', String(pid), '/T', '/F'],
      { windowsHide: true },
      () => resolve(),
    );
  });
}
