// info 孤儿浏览器回收：worker 异常退出后遗留的受管 Chromium
// info 语义与上游一致：owner 进程已死即回收（上游 orphan-registry 另有 15s 宽限）
// info 识别依据：上游以临时 profile 目录启动受管 Chromium（目录名前缀 omp-chrome-profile-）
// info 判定：命令行命中受管 profile 标记，且父进程已不存在 → 终止进程树并清理 profile 目录
// info 仅处理受管 profile 的 Chromium，用户自开浏览器不受影响

import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** 受管 Chromium 的临时 profile 目录名前缀（上游启动器使用） */
const MANAGED_PROFILE_MARKER = 'omp-chrome-profile-';

/** 浏览器进程信息 */
interface BrowserProcessInfo {
  /** 进程 id */
  pid: number;
  /** 父进程 id */
  parentPid: number;
  /** 完整命令行 */
  commandLine: string;
}

/** 判定进程是否存活 */
function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // info EPERM 表示进程存在但无权探测（仍视为存活，避免误杀）
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** 终止进程树（Windows 走 taskkill /T，POSIX 走进程组） */
async function killProcessTree(pid: number): Promise<void> {
  try {
    if (process.platform === 'win32') {
      await execFileAsync('taskkill', ['/T', '/F', '/PID', String(pid)]);
      return;
    }
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // info 进程已退出时无需处理
    }
  }
}

/** 列出浏览器进程（Windows 走 CIM 查询，其他平台返回空表） */
async function listBrowserProcesses(): Promise<BrowserProcessInfo[]> {
  if (process.platform !== 'win32') {
    return [];
  }
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='msedge.exe'\" | " +
          'Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress',
      ],
      { maxBuffer: 8 * 1024 * 1024, timeout: 20_000 },
    );
    const parsed = JSON.parse(stdout.trim() || '[]') as unknown;
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows
      .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
      .map((row) => ({
        pid: Number(row.ProcessId ?? 0),
        parentPid: Number(row.ParentProcessId ?? 0),
        commandLine: String(row.CommandLine ?? ''),
      }))
      .filter((item) => item.pid > 0);
  } catch {
    // info 探测失败不阻断启动（回收为尽力而为）
    return [];
  }
}

/** 从命令行提取受管 profile 目录 */
function extractManagedProfileDir(commandLine: string): string | null {
  const match = commandLine.match(/--user-data-dir="?([^"\s]+)"?/);
  if (!match) {
    return null;
  }
  const dir = match[1];
  return dir.includes(MANAGED_PROFILE_MARKER) ? dir : null;
}

/**
 * 回收孤儿受管浏览器（owner 进程已死的 Chromium）。
 * 返回回收数量；探测失败返回 0（尽力而为，不阻断业务流程）。
 */
export async function reapOrphanBrowsers(): Promise<number> {
  const processes = await listBrowserProcesses();
  let reaped = 0;
  for (const item of processes) {
    const profileDir = extractManagedProfileDir(item.commandLine);
    if (!profileDir) {
      continue;
    }
    // info owner 存活即保留：可能是另一存活 worker 正在使用的浏览器
    if (isProcessAlive(item.parentPid)) {
      continue;
    }
    await killProcessTree(item.pid);
    reaped += 1;
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // info profile 清理失败不影响回收结论（下次启动继续尝试）
    }
  }
  return reaped;
}

/** 受管 profile 根目录（临时目录下的上游 profile 前缀，用于诊断） */
export function managedProfileRoot(): string {
  return `${tmpdir()}${MANAGED_PROFILE_MARKER}`;
}
