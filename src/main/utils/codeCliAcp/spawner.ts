// info ACP 子进程 spawn/kill 封装
// info kill 语义：Windows taskkill 进程树强杀（覆盖 CLI spawn 的孙进程）；非 Windows 进程组 SIGTERM
// info 退出等待：exit 事件或 5 秒超时兜底 resolve（强杀后进程通常立即退出）

import { spawn as cpSpawn, exec } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { CliSpawnSpec } from '../../../shared/types/codeCliAcp';

// info kill 后等待退出的上限（ms）
const EXIT_WAIT_TIMEOUT_MS = 5_000;

// info spawn 输出：子进程句柄 + 确认退出后的 kill 函数
export interface AcpProcessHandle {
  // info 子进程（stdout/stderr 为 pipe 流，由连接层消费）
  child: ChildProcess;
  // info 强杀进程树并等待退出（重复调用幂等）
  kill: () => Promise<void>;
}

// info spawn ACP 子进程（detached 建立进程组 + windowsHide 隐藏控制台窗口）
export function spawnAcpProcess(spec: CliSpawnSpec, platform: NodeJS.Platform): AcpProcessHandle {
  const child = cpSpawn(spec.command, spec.args, {
    cwd: spec.cwd,
    // info detached 建立独立进程组（非 Windows 用 -pid 杀组）
    detached: true,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...spec.env },
  });
  const pid = child.pid ?? -1;

  // info 退出状态记录：exit 事件只触发一次，之后 kill 无需重复强杀
  let exited = false;
  let exitSignal: (() => void) | null = null;
  const exitPromise = new Promise<void>((resolve) => {
    exitSignal = resolve;
  });
  child.once('exit', () => {
    exited = true;
    exitSignal?.();
  });

  const kill = async (): Promise<void> => {
    // info 幂等：已退出直接返回
    if (exited) {
      return;
    }
    if (platform === 'win32') {
      // info Windows：taskkill /T 强杀整棵进程树（含孙进程）
      await new Promise<void>((resolve) => {
        exec(`taskkill /PID ${pid} /T /F`, () => resolve());
      });
    } else {
      // info 非 Windows：向进程组发 SIGTERM
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        // info 进程组已不存在：忽略
      }
    }
    // info 等待退出（exit 事件驱动），5 秒超时兜底 resolve
    await Promise.race([
      exitPromise,
      new Promise<void>((resolve) => setTimeout(resolve, EXIT_WAIT_TIMEOUT_MS)),
    ]);
  };

  return { child, kill };
}
