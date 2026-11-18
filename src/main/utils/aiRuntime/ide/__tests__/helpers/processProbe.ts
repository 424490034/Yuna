/**
 * 进程探针辅助：真实进程存活与按命令行统计。
 */
import { execFileSync } from 'node:child_process';

/**
 * 判断进程是否仍存活。
 *
 * @param pid 进程号
 * @returns 是否存活
 */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * 统计命令行包含标记的指定进程数（仅 Windows 可查）。
 *
 * @param name 进程映像名
 * @param marker 命令行包含的标记
 * @returns 进程数
 */
export function countProcesses(name: string, marker: string): number {
  if (process.platform !== 'win32') {
    return 0;
  }
  const script = [
    `$items = Get-CimInstance Win32_Process -Filter "Name='${name}'"`,
    `$items = $items | Where-Object { $_.CommandLine -like '*${marker}*' }`,
    '($items | Measure-Object).Count',
  ].join('; ');
  const output = execFileSync('powershell', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
    timeout: 20_000,
  });
  return Number.parseInt(output.trim(), 10) || 0;
}
