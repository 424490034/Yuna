// info 托管进程退出兜底：exit 事件内只能同步执行，按平台回收整棵进程树

import { execFileSync } from 'node:child_process';
import { resolveTrustedWindowsSystemTool } from '../../ai/tools/basics/executeCommandShell';

/**
 * 同步终止托管进程树
 *
 * exit 事件内无法 await 异步 taskkill，Windows 用同步 taskkill /T /F 连同
 * shim 后代一起终止；POSIX 向独立进程组发 SIGTERM，失败后回落直接终止。
 *
 * @param pid 托管进程的根 pid
 */
export function killOwnedProcessTreeSync(pid: number): void {
  if (process.platform === 'win32') {
    try {
      execFileSync(resolveTrustedWindowsSystemTool('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 3000,
      });
    } catch {
      // 进程可能已退出，忽略
    }
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // 进程可能已退出，忽略
    }
  }
}
