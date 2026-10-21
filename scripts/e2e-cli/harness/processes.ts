// info 跨平台进程表读取与匹配（P1-7 真实进程断言：不依赖应用自报状态）
// info Windows 用 CIM 取 ProcessId/Name/CommandLine，POSIX 用 ps 取 pid + 完整命令行

import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

// info 进程快照条目
export interface ProcessInfo {
  pid: number;
  name: string;
  commandLine: string;
}

// info 读取进程表的超时（CIM 查询在低配机器上可能数秒）
const LIST_TIMEOUT_MS = 30_000;

// info 幂等归一：CIM 单条结果返回对象、多条返回数组
function toArray<T>(value: T | T[] | null | undefined): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

// info 解析 Windows CIM JSON 输出
function parseWindowsProcesses(stdout: string): ProcessInfo[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as
    | { ProcessId?: number; Name?: string; CommandLine?: string | null }
    | Array<{ ProcessId?: number; Name?: string; CommandLine?: string | null }>;
  return toArray(parsed)
    .map((item) => ({
      pid: typeof item.ProcessId === 'number' ? item.ProcessId : 0,
      name: item.Name ?? '',
      commandLine: item.CommandLine ?? '',
    }))
    .filter((item) => item.pid > 0);
}

// info 解析 POSIX ps 输出（pid + command 单行）
function parsePosixProcesses(stdout: string): ProcessInfo[] {
  const result: ProcessInfo[] = [];
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const spaceIndex = trimmed.indexOf(' ');
    if (spaceIndex <= 0) continue;
    const pid = Number.parseInt(trimmed.slice(0, spaceIndex), 10);
    if (!Number.isFinite(pid) || pid <= 0) continue;
    const commandLine = trimmed.slice(spaceIndex + 1).trim();
    // info POSIX 无独立进程名字段，取命令行首段基名
    const firstToken = commandLine.split(/\s+/)[0] ?? '';
    result.push({ pid, name: firstToken.split('/').pop() ?? firstToken, commandLine });
  }
  return result;
}

/** 读取当前进程表快照 */
export async function listProcesses(): Promise<ProcessInfo[]> {
  if (process.platform === 'win32') {
    const { stdout } = await execFileAsync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress',
      ],
      { timeout: LIST_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
    );
    return parseWindowsProcesses(stdout);
  }
  const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,command='], {
    timeout: LIST_TIMEOUT_MS,
    maxBuffer: 32 * 1024 * 1024,
  });
  return parsePosixProcesses(stdout);
}

/** 记录基线 pid 集合（用于排除测试开始前已存在的同名进程） */
export async function snapshotPids(): Promise<Set<number>> {
  const processes = await listProcesses();
  return new Set(processes.map((item) => item.pid));
}

/**
 * 在基线之后新增的进程中查找命中命中词的条目。
 * needles 为命令行子串（大小写不敏感）；excludeNeedles 命中即排除（用于剔除终端包装进程）。
 */
export async function findNewProcessesByNeedles(
  baseline: Set<number>,
  needles: readonly string[],
  excludeNeedles: readonly string[] = [],
): Promise<ProcessInfo[]> {
  const lowerNeedles = needles.map((needle) => needle.toLowerCase());
  const lowerExcludes = excludeNeedles.map((needle) => needle.toLowerCase());
  const processes = await listProcesses();
  return processes.filter((item) => {
    if (baseline.has(item.pid)) return false;
    const haystack = `${item.name} ${item.commandLine}`.toLowerCase();
    if (lowerExcludes.some((needle) => haystack.includes(needle))) return false;
    return lowerNeedles.some((needle) => haystack.includes(needle));
  });
}

/** 轮询等待匹配进程出现（超时返回空数组，不抛错） */
export async function waitForNewProcesses(
  baseline: Set<number>,
  needles: readonly string[],
  timeoutMs: number,
  options: { excludeNeedles?: readonly string[]; intervalMs?: number } = {},
): Promise<ProcessInfo[]> {
  const deadline = Date.now() + timeoutMs;
  const intervalMs = options.intervalMs ?? 1_000;
  while (Date.now() < deadline) {
    try {
      const matched = await findNewProcessesByNeedles(
        baseline,
        needles,
        options.excludeNeedles ?? [],
      );
      if (matched.length > 0) return matched;
    } catch {
      // info 进程表读取瞬时失败：继续轮询
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return [];
}

/** 强制结束进程树（失败静默，用例收尾用） */
export async function killProcessTree(pid: number): Promise<void> {
  try {
    if (process.platform === 'win32') {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        timeout: 15_000,
        windowsHide: true,
      });
      return;
    }
    process.kill(pid, 'SIGKILL');
  } catch {
    // info 进程可能已自行退出
  }
}

/**
 * 循环清理基线之后命中的进程，直到无可清理项或达到轮次上限。
 * 终端外壳会派生 cmd/node 子进程，单次 taskkill 后可能仍有新进程冒出，故需多轮复扫。
 * 返回最终仍残留的进程（正常应为空）。
 */
export async function killAllMatchingProcesses(
  baseline: Set<number>,
  needles: readonly string[],
  rounds = 3,
): Promise<ProcessInfo[]> {
  for (let round = 0; round < rounds; round += 1) {
    let matched: ProcessInfo[] = [];
    try {
      matched = await findNewProcessesByNeedles(baseline, needles);
    } catch {
      return [];
    }
    if (matched.length === 0) return [];
    for (const item of matched) {
      await killProcessTree(item.pid);
    }
    // info 等待派生进程退出后再复扫（Windows 进程树退出有延迟）
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }
  try {
    return await findNewProcessesByNeedles(baseline, needles);
  } catch {
    return [];
  }
}
