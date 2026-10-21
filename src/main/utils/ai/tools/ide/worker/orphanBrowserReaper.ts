// info 孤儿浏览器回收：worker 异常退出后遗留的受管 Chromium
// info 识别依据：受管 Chromium 以系统临时目录下的 profile 前缀目录启动（目录名前缀 omp-chrome-profile-）
// info 回收条件：profile 目录位于临时目录直属子目录、目录名前缀匹配、镜像为 Chromium 可执行文件、且 owner 进程已死
// info 安全边界：任一边界校验不通过时既不终止进程也不删除目录，避免误杀用户浏览器与误删用户数据目录
// info 尽力而为：探测失败静默降级返回 0，不阻断业务流程

import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

/** promisify 后的 execFile（异步执行系统命令） */
const execFileAsync = promisify(execFile);

/** 受管 Chromium 的临时 profile 目录名前缀 */
const MANAGED_PROFILE_MARKER = 'omp-chrome-profile-';

/** 受管 Chromium 可执行文件名（去掉 .exe 后比较，大小写不敏感） */
const MANAGED_BROWSER_EXECUTABLE_NAMES = new Set(['chrome', 'msedge']);

/** 浏览器进程信息 */
export interface BrowserProcessInfo {
  /** 进程 id */
  pid: number;
  /** 父进程 id */
  parentPid: number;
  /** 完整命令行 */
  commandLine: string;
  /** 进程镜像可执行文件路径（受管性校验依据，取不到即跳过该进程） */
  executablePath: string;
}

/** 回收器依赖（可注入替身便于单测；生产使用系统实现） */
export interface OrphanReaperDependencies {
  /** 列出系统上的浏览器进程 */
  listProcesses: () => Promise<BrowserProcessInfo[]>;
  /** 判定进程是否存活 */
  isProcessAlive: (pid: number) => boolean;
  /** 终止进程树 */
  killProcessTree: (pid: number) => Promise<void>;
  /** 删除目录 */
  removeDir: (dirPath: string) => void;
  /** 系统临时目录（边界校验基准） */
  tmpRoot: string;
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
          'Select-Object ProcessId,ParentProcessId,CommandLine,ExecutablePath | ConvertTo-Json -Compress',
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
        executablePath: String(row.ExecutablePath ?? ''),
      }))
      .filter((item) => item.pid > 0);
  } catch {
    // info 探测失败不阻断启动（回收为尽力而为）
    return [];
  }
}

/** 从命令行提取 --user-data-dir 参数值（兼容引号包裹与含空格路径） */
function extractUserDataDir(commandLine: string): string | null {
  const match = /--user-data-dir=(?:"([^"]+)"|'([^']+)'|([^\s]+))/.exec(commandLine);
  if (!match) {
    return null;
  }
  const value = match[1] ?? match[2] ?? match[3] ?? '';
  return value.length > 0 ? value : null;
}

/** 路径相等判定（Windows 文件系统大小写不敏感） */
function isSamePath(left: string, right: string): boolean {
  if (process.platform === 'win32') {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

/** 判定候选目录是否为受管 profile 目录（临时目录直属子目录 + 目录名前缀匹配） */
function isManagedProfileDir(resolvedDir: string, tmpRoot: string): boolean {
  if (!isSamePath(dirname(resolvedDir), tmpRoot)) {
    return false;
  }
  return basename(resolvedDir).startsWith(MANAGED_PROFILE_MARKER);
}

/** 判定删除目标是否仍在临时目录内（防越界删除的二次防御） */
function isInsideTmpRoot(resolvedDir: string, tmpRoot: string): boolean {
  const relativePath = relative(tmpRoot, resolvedDir);
  // info 相对路径为空意味着目标就是临时目录本身，绝不可删除
  if (!relativePath) {
    return false;
  }
  // info 相对路径为绝对路径说明跨越了盘符等边界，视为越界
  if (isAbsolute(relativePath)) {
    return false;
  }
  return !relativePath.split(/[\\/]/).includes('..');
}

/** 判定镜像路径是否为受管 Chromium 可执行文件 */
function isManagedBrowserExecutable(executablePath: string): boolean {
  if (!executablePath) {
    return false;
  }
  const name = basename(executablePath).toLowerCase();
  const bareName = name.endsWith('.exe') ? name.slice(0, -'.exe'.length) : name;
  return MANAGED_BROWSER_EXECUTABLE_NAMES.has(bareName);
}

/** 创建默认依赖（基于系统探测的实现） */
function createDefaultDependencies(): OrphanReaperDependencies {
  return {
    listProcesses: listBrowserProcesses,
    isProcessAlive,
    killProcessTree,
    removeDir: (dirPath: string) => {
      rmSync(dirPath, { recursive: true, force: true });
    },
    tmpRoot: resolve(tmpdir()),
  };
}

/**
 * 回收孤儿受管浏览器（owner 进程已死的 Chromium）。
 * 返回回收数量；探测失败返回 0（尽力而为，不阻断业务流程）。
 * @param overrides 可注入依赖（单测替身）；缺省时使用系统实现
 */
export async function reapOrphanBrowsers(
  overrides?: Partial<OrphanReaperDependencies>,
): Promise<number> {
  const deps: OrphanReaperDependencies = {
    ...createDefaultDependencies(),
    ...overrides,
    tmpRoot: overrides?.tmpRoot ?? resolve(tmpdir()),
  };
  /** 系统上枚举到的浏览器进程 */
  let processes: BrowserProcessInfo[] = [];
  try {
    processes = await deps.listProcesses();
  } catch {
    // info 枚举失败不阻断业务流程（回收为尽力而为）
    return 0;
  }
  let reaped = 0;
  for (const item of processes) {
    /** 命令行中的 profile 目录 */
    const profileDir = extractUserDataDir(item.commandLine);
    if (!profileDir) {
      continue;
    }
    /** 归一化后的 profile 目录 */
    const resolvedDir = resolve(profileDir);
    // info 边界校验：profile 目录必须是临时目录的直属子目录且目录名前缀匹配
    if (!isManagedProfileDir(resolvedDir, deps.tmpRoot)) {
      continue;
    }
    // info 删除前二次防御：确认目标仍在临时目录内（无 .. 且非绝对路径）
    if (!isInsideTmpRoot(resolvedDir, deps.tmpRoot)) {
      continue;
    }
    // info 镜像校验：可执行文件取不到或非 Chromium 时跳过该 pid
    if (!isManagedBrowserExecutable(item.executablePath)) {
      continue;
    }
    // info owner 存活即保留：可能是另一存活 worker 正在使用的浏览器
    if (deps.isProcessAlive(item.parentPid)) {
      continue;
    }
    await deps.killProcessTree(item.pid);
    reaped += 1;
    try {
      deps.removeDir(resolvedDir);
    } catch {
      // info profile 清理失败不影响回收结论（下次启动继续尝试）
    }
  }
  return reaped;
}

/**
 * 受管 profile 根前缀（系统临时目录 + 受管目录名前缀）。
 * info 返回的是前缀路径（用于诊断与匹配），并非实际存在的目录。
 */
export function managedProfileRoot(): string {
  return join(tmpdir(), MANAGED_PROFILE_MARKER);
}
