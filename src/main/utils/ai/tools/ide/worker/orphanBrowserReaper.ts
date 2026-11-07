// info 孤儿浏览器回收：worker 异常退出后遗留的受管 Chromium
// info 识别依据：受管 Chromium 以系统临时目录下的 profile 前缀目录启动（目录名前缀 omp-chrome-profile-）
// info 回收条件：profile 目录位于临时目录直属子目录、目录名前缀匹配、镜像为 Chromium 可执行文件、且 owner 进程已死
// info 安全边界：任一边界校验不通过时既不终止进程也不删除目录，避免误杀用户浏览器与误删用户数据目录
// info 尽力而为：探测失败静默降级返回 0，不阻断业务流程

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

/** promisify 后的 execFile（异步执行系统命令） */
const execFileAsync = promisify(execFile);

/** 受管 Chromium 的临时 profile 目录名前缀 */
const MANAGED_PROFILE_MARKER = 'omp-chrome-profile-';

/** 受管 Chromium 可执行文件名（去扩展名后比较，大小写不敏感；覆盖 macOS 全名与开源构建命名） */
const MANAGED_BROWSER_EXECUTABLE_NAMES = new Set([
  'chrome',
  'chromium',
  'chromium-browser',
  'google chrome',
  'msedge',
  'microsoft edge',
]);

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
  /** 目标平台（注入替身便于单测 POSIX 分支；缺省取当前进程平台） */
  platform: NodeJS.Platform;
  /** 执行 ps 命令并返回 stdout（仅 POSIX 枚举使用） */
  runPs: (args: string[]) => Promise<string>;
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

/** 按平台分发进程枚举：Windows 走 CIM 查询，POSIX 走 ps 宽输出加 comm 补齐 */
async function listBrowserProcesses(deps: OrphanReaperDependencies): Promise<BrowserProcessInfo[]> {
  if (deps.platform === 'win32') {
    return listWindowsBrowserProcesses();
  }
  return listPosixBrowserProcesses(deps);
}

/** 列出 Windows 浏览器进程（CIM 查询） */
async function listWindowsBrowserProcesses(): Promise<BrowserProcessInfo[]> {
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

/** 执行 ps 命令并返回 stdout（默认实现：忽略 stderr，非零退出按失败处理） */
function runDefaultPs(args: string[]): Promise<string> {
  return new Promise<string>((resolvePromise, rejectPromise) => {
    const child: ChildProcess = spawn('ps', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    /** stdout 分块累积 */
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise(stdout);
      } else {
        rejectPromise(new Error(`ps 退出码 ${code ?? '未知'}`));
      }
    });
  });
}

/** 列出 POSIX 浏览器进程（ps 宽输出提供 pid/ppid 与完整命令行，comm 查询补齐含空格镜像路径） */
async function listPosixBrowserProcesses(deps: OrphanReaperDependencies): Promise<BrowserProcessInfo[]> {
  try {
    const [wideText, commText] = await Promise.all([
      deps.runPs(['-eo', 'pid=,ppid=,comm=,args=']),
      deps.runPs(['-eo', 'pid=,ppid=,comm=']),
    ]);
    /** pid → 含空格完整镜像路径（comm 查询提供） */
    const commByPid = parsePosixCommList(commText);
    return parsePosixProcessList(wideText)
      .map((item) => ({ ...item, executablePath: commByPid.get(item.pid) ?? item.executablePath }))
      .filter((item) => isManagedBrowserExecutable(item.executablePath));
  } catch {
    // info 探测失败不阻断业务流程（回收为尽力而为）
    return [];
  }
}

/**
 * 解析 ps 宽输出（pid=,ppid=,comm=,args=）为进程信息列表。
 * info 列间以空白分隔，镜像列取首个空白前 token，其后整体作为完整命令行（与 Windows 命令行含 argv0 的形状一致）；
 * 表头行、空行与缺列的僵尸行直接忽略。
 */
export function parsePosixProcessList(text: string): BrowserProcessInfo[] {
  const result: BrowserProcessInfo[] = [];
  for (const line of text.split('\n')) {
    /** 去除行首缩进后的剩余文本 */
    const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!match) {
      continue;
    }
    /** 镜像列与其后命令行的分隔点（首个空白） */
    const rest = match[3];
    const splitAt = rest.search(/\s/);
    if (splitAt < 0) {
      continue;
    }
    result.push({
      pid: Number(match[1]),
      parentPid: Number(match[2]),
      executablePath: rest.slice(0, splitAt),
      commandLine: rest.trim(),
    });
  }
  return result;
}

/**
 * 解析 ps comm 查询输出（pid=,ppid=,comm=）为 pid → 镜像路径映射。
 * info comm 为末列，取词直至行尾，从而保留含空格的完整镜像路径。
 */
export function parsePosixCommList(text: string): Map<number, string> {
  const result = new Map<number, string>();
  for (const line of text.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (!match) {
      continue;
    }
    result.set(Number(match[1]), match[3]);
  }
  return result;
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
function createDefaultDependencyBase(): Omit<OrphanReaperDependencies, 'listProcesses'> {
  return {
    platform: process.platform,
    runPs: runDefaultPs,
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
    ...createDefaultDependencyBase(),
    listProcesses: async () => [],
    ...overrides,
    platform: overrides?.platform ?? process.platform,
    runPs: overrides?.runPs ?? runDefaultPs,
    tmpRoot: overrides?.tmpRoot ?? resolve(tmpdir()),
  };
  // info 默认枚举按平台分发且需读取最终依赖集合，装配完成后回填绑定
  if (!overrides?.listProcesses) {
    deps.listProcesses = () => listBrowserProcesses(deps);
  }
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
