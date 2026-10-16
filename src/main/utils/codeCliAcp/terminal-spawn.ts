// info 委托终端子进程 spawn：无 args 时经平台 shell 执行整行命令（复合命令语义），有 args 时按 argv 直执
// info Windows 走 taskkill /T 进程树强杀；非 Windows 建独立进程组后按组 SIGKILL

import { exec, spawn as cpSpawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { TerminalCreateParams, TerminalProcess } from './terminal-delegate';

// info 解析执行形态：无 args → 平台 shell 包裹整行；有 args → argv 直执
function resolveCommand(params: TerminalCreateParams): { command: string; args: string[] } {
  const args = params.args ?? [];
  if (args.length === 0) {
    if (process.platform === 'win32') {
      return { command: 'cmd', args: ['/C', params.command] };
    }
    return { command: '/bin/sh', args: ['-c', params.command] };
  }
  return { command: params.command, args };
}

// info spawn 委托终端进程（defaultCwd 为 CLI 未指定 cwd 时的回退工作目录）
export function spawnTerminalProcess(params: TerminalCreateParams, defaultCwd?: string): TerminalProcess {
  const resolved = resolveCommand(params);
  const env = { ...process.env, ...(params.env ?? {}) } as Record<string, string>;
  const child: ChildProcess = cpSpawn(resolved.command, resolved.args, {
    cwd: params.cwd ?? defaultCwd,
    env,
    windowsHide: true,
    // info 非 Windows：detached 建独立进程组，供按组强杀
    ...(process.platform === 'win32' ? {} : { detached: true }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const pid = child.pid ?? -1;

  // info 终端进程句柄（onOutput/onExit 由终端注册表在 spawn 返回后接线）
  const proc: TerminalProcess = {
    onOutput: () => undefined,
    onExit: () => undefined,
    kill: () => {
      if (process.platform === 'win32') {
        exec(`taskkill /PID ${pid} /T /F`, { windowsHide: true }, () => undefined);
      } else {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {
          // info 进程组已不存在：忽略
        }
      }
    },
  };

  child.stdout?.on('data', (chunk: Buffer) => proc.onOutput(chunk.toString('utf-8')));
  child.stderr?.on('data', (chunk: Buffer) => proc.onOutput(chunk.toString('utf-8')));
  child.once('exit', (code: number | null) => proc.onExit({ exitCode: code, signaled: false }));
  child.once('error', () => proc.onExit({ exitCode: null, signaled: false }));
  return proc;
}
