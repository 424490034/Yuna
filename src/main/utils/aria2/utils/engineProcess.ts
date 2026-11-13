import { execFileSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import { basename, normalize } from 'node:path';
import { aria2Logger } from '../../logger';

/** 进程身份信息 */
export interface ProcessIdentity {
  /** 进程名 */
  name: string;
  /** 可执行文件路径 */
  executablePath: string | null;
  /** 完整命令行 */
  commandLine: string | null;
}

/** 引擎归属记录 */
export interface EngineOwnershipRecord {
  /** 记录版本 */
  version: 1;
  /** 引擎进程 ID */
  pid: number;
  /** 引擎二进制路径 */
  binaryPath: string;
  /** RPC 端口 */
  rpcPort: number;
  /** 用于确认归属的启动参数 */
  argumentMarkers: string[];
  /** 记录写入时间 */
  startedAt: number;
}

/** 归属记录解析结果 */
export interface ParsedOwnershipRecord {
  /** 进程 ID */
  pid: number | null;
  /** 结构化记录，旧版纯 PID 文件为 null */
  record: EngineOwnershipRecord | null;
}

/** 期望的引擎进程信息 */
export interface ExpectedEngineProcess {
  /** 引擎二进制路径 */
  binaryPath: string;
  /** 启动参数 */
  args: string[];
}

/** 残留进程清理的跳过原因 */
export type StaleCleanupSkipReason =
  | 'read-failed'
  | 'invalid-pid'
  | 'current-process'
  | 'not-running'
  | 'name-query-failed'
  | 'not-aria2'
  | 'ownership-unverified'
  | 'kill-failed';

/** 残留进程清理结果 */
export interface CleanupStaleEngineProcessResult {
  /** 目标 PID */
  pid: number | null;
  /** 是否已终止 */
  killed: boolean;
  /** 跳过原因 */
  skipReason: StaleCleanupSkipReason | null;
  /** 读取到的归属记录 */
  record: EngineOwnershipRecord | null;
}

/** 残留进程清理的可注入副作用 */
export interface CleanupStaleEngineProcessOptions {
  /** PID 文件路径 */
  pidPath: string;
  /** 判断进程是否存活 */
  isRunning: (pid: number) => boolean;
  /** 读取 PID 文件 */
  readPid: (pidPath: string) => string;
  /** 删除 PID 文件 */
  unlinkPid: (pidPath: string) => void;
  /** 查询进程身份 */
  queryProcess: (pid: number) => ProcessIdentity | null;
  /** 终止进程 */
  kill: (pid: number) => void;
  /** 期望的引擎进程信息 */
  expected: ExpectedEngineProcess;
}

/** 归属确认所需的启动参数前缀 */
const OWNER_MARKER_PREFIXES = [
  '--conf-path=',
  '--save-session=',
  '--rpc-max-request-size=',
] as const;

/** 至少匹配的归属参数数量 */
const MIN_OWNER_MARKER_MATCHES = 2;

/**
 * 解析 PID 文件内容
 * @param raw 文件内容
 * @returns 有效 PID 或 null
 */
export const parseEnginePid = (raw: string): number | null => {
  const trimmed = raw.trim();
  // 仅接受纯数字
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const pid = Number(trimmed);
  // 排除零与超出安全整数范围的 PID
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return null;
  }
  return pid;
};

/**
 * 判断进程名是否属于 aria2
 * @param name 进程名
 * @returns 是否为 aria2 进程
 */
export const isAria2ProcessName = (name: string): boolean => {
  return /(^|[/\\])aria2c(?:\.exe)?$/i.test(name);
};

/**
 * 解析归属记录
 * 兼容旧版纯 PID 文件与新版 JSON 记录
 * @param raw 文件内容
 * @returns 解析结果
 */
export const parseOwnershipRecord = (raw: string): ParsedOwnershipRecord => {
  const text = raw.trim();
  if (!text.startsWith('{')) {
    return { pid: parseEnginePid(text), record: null };
  }
  try {
    const value = JSON.parse(text) as Partial<EngineOwnershipRecord>;
    if (
      value.version !== 1 ||
      typeof value.pid !== 'number' ||
      !Number.isSafeInteger(value.pid) ||
      value.pid <= 0 ||
      typeof value.binaryPath !== 'string' ||
      value.binaryPath.length === 0 ||
      !Array.isArray(value.argumentMarkers) ||
      value.argumentMarkers.length === 0
    ) {
      return { pid: null, record: null };
    }
    return {
      pid: value.pid,
      record: {
        version: 1,
        pid: value.pid,
        binaryPath: value.binaryPath,
        rpcPort:
          typeof value.rpcPort === 'number' && Number.isFinite(value.rpcPort)
            ? value.rpcPort
            : 0,
        argumentMarkers: value.argumentMarkers.filter(
          (item): item is string => typeof item === 'string',
        ),
        startedAt:
          typeof value.startedAt === 'number' && Number.isFinite(value.startedAt)
            ? value.startedAt
            : 0,
      },
    };
  } catch {
    return { pid: null, record: null };
  }
};

/**
 * 构建引擎归属记录
 * @param params 归属记录参数
 * @returns 归属记录
 */
export const buildOwnershipRecord = ({
  pid,
  binaryPath,
  args,
  startedAt = Date.now(),
}: {
  pid: number;
  binaryPath: string;
  args: string[];
  startedAt?: number;
}): EngineOwnershipRecord => {
  const portArg = args.find((arg) => arg.startsWith('--rpc-listen-port='));
  const rpcPort = Number(portArg?.slice('--rpc-listen-port='.length) ?? 0);
  return {
    version: 1,
    pid,
    binaryPath,
    rpcPort: Number.isFinite(rpcPort) ? rpcPort : 0,
    argumentMarkers: args.filter((arg) =>
      OWNER_MARKER_PREFIXES.some((prefix) => arg.startsWith(prefix)),
    ),
    startedAt,
  };
};

/**
 * 比较两个路径是否相同
 * @param left 左侧路径
 * @param right 右侧路径
 * @returns 是否相同
 */
const samePath = (left: string, right: string): boolean => {
  const normalizePath = (value: string) => {
    const normalized = normalize(value);
    return process.platform === 'win32'
      ? normalized.toLowerCase()
      : normalized;
  };
  return normalizePath(left) === normalizePath(right);
};

/**
 * 判断进程是否匹配期望的引擎
 * @param identity 进程身份
 * @param record 归属记录
 * @param expected 期望的引擎信息
 * @returns 是否匹配
 */
const matchesExpectedEngine = (
  identity: ProcessIdentity,
  record: EngineOwnershipRecord | null,
  expected: ExpectedEngineProcess,
): boolean => {
  const commandLine = identity.commandLine ?? '';
  const executableMatches = identity.executablePath
    ? samePath(identity.executablePath, expected.binaryPath)
    : commandLine.includes(expected.binaryPath);
  const ownershipMatches =
    record !== null &&
    record.pid > 0 &&
    samePath(record.binaryPath, expected.binaryPath) &&
    record.argumentMarkers.every((marker) => commandLine.includes(marker));
  const expectedMarkers = expected.args.filter((arg) =>
    OWNER_MARKER_PREFIXES.some((prefix) => arg.startsWith(prefix)),
  );
  const markerMatches = expectedMarkers.filter((marker) =>
    commandLine.includes(marker),
  ).length;

  return (
    (executableMatches || ownershipMatches) &&
    markerMatches >= MIN_OWNER_MARKER_MATCHES
  );
};

/**
 * 清理残留引擎进程
 * 所有副作用通过参数注入，保证可测试且不会误杀无关进程
 * @param options 清理参数
 * @returns 清理结果
 */
export const cleanupStaleEngineProcess = (
  options: CleanupStaleEngineProcessOptions,
): CleanupStaleEngineProcessResult => {
  const {
    pidPath,
    isRunning,
    readPid,
    unlinkPid,
    queryProcess,
    kill,
    expected,
  } = options;
  let pid: number | null = null;
  let record: EngineOwnershipRecord | null = null;
  let killed = false;
  let skipReason: StaleCleanupSkipReason | null = null;

  try {
    let raw = '';
    // 读取 PID 文件内容
    try {
      raw = readPid(pidPath);
    } catch {
      skipReason = 'read-failed';
    }

    // 读取成功后校验 PID 并决定是否终止
    if (!skipReason) {
      const parsed = parseOwnershipRecord(raw);
      pid = parsed.pid;
      record = parsed.record;
      if (pid === null) {
        skipReason = 'invalid-pid';
      } else if (pid === process.pid) {
        // 当前进程绝不终止
        skipReason = 'current-process';
      } else if (!isRunning(pid)) {
        skipReason = 'not-running';
      } else {
        const identity = queryProcess(pid);
        const name = identity?.executablePath
          ? basename(identity.executablePath)
          : (identity?.name ?? '');
        if (!identity || !name || !isAria2ProcessName(name)) {
          skipReason = identity ? 'not-aria2' : 'name-query-failed';
        } else if (!matchesExpectedEngine(identity, record, expected)) {
          // 可执行文件或启动参数不匹配时保守跳过
          skipReason = 'ownership-unverified';
        } else {
          try {
            kill(pid);
            killed = true;
          } catch {
            skipReason = 'kill-failed';
          }
        }
      }
    }
  } finally {
    // 无论清理结果如何都尝试删除 PID 文件
    try {
      unlinkPid(pidPath);
    } catch {
      // 删除失败不阻断启动
    }
  }

  return { pid, killed, skipReason, record };
};

/**
 * 执行命令并返回输出
 * @param command 命令
 * @param args 参数
 * @returns 输出，失败返回 null
 */
const execForOutput = (command: string, args: string[]): string | null => {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    }).trim();
  } catch (err) {
    aria2Logger.warn('[Yuna-Aria2] query engine process failed:', err);
    return null;
  }
};

/**
 * 查询指定 PID 的进程身份
 * @param pid 进程 ID
 * @returns 进程身份或 null
 */
const queryProcessIdentity = (pid: number): ProcessIdentity | null => {
  if (process.platform === 'win32') {
    const script = [
      `Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'`,
      'Select-Object Name,ExecutablePath,CommandLine',
      'ConvertTo-Json -Compress',
    ].join(' | ');
    const output = execForOutput('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      script,
    ]);
    if (!output) {
      return null;
    }
    try {
      const parsed = JSON.parse(output) as {
        Name?: string;
        ExecutablePath?: string | null;
        CommandLine?: string | null;
      };
      return {
        name: parsed.Name ?? '',
        executablePath: parsed.ExecutablePath ?? null,
        commandLine: parsed.CommandLine ?? null,
      };
    } catch {
      return null;
    }
  }

  const executablePath = execForOutput('ps', ['-p', String(pid), '-o', 'comm=']);
  const commandLine = execForOutput('ps', ['-p', String(pid), '-o', 'args=']);
  if (!executablePath && !commandLine) {
    return null;
  }
  return {
    name: executablePath ? basename(executablePath) : '',
    executablePath,
    commandLine,
  };
};

/** 判断进程是否存活 */
const isProcessAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** 终止指定进程 */
const killProcess = (pid: number): void => {
  process.kill(pid, 'SIGKILL');
};

/**
 * 等待进程退出
 * @param pid 进程 ID
 * @param timeout 最大等待时间（毫秒）
 */
const waitForProcessExit = async (
  pid: number,
  timeout = 5000,
): Promise<void> => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline && isProcessAlive(pid)) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

/** 读取 PID 文件内容 */
const readPidFile = (pidPath: string): string => {
  return readFileSync(pidPath, 'utf8');
};

/** 删除 PID 文件 */
const unlinkPidFile = (pidPath: string): void => {
  unlinkSync(pidPath);
};

/**
 * 使用真实系统能力清理残留引擎进程
 * 清理失败只记录日志，不阻断应用启动
 * @param options 清理参数
 */
export const cleanupStaleEngineProcessFile = async ({
  pidPath,
  expected,
}: {
  pidPath: string;
  expected: ExpectedEngineProcess;
}): Promise<void> => {
  try {
    const result = cleanupStaleEngineProcess({
      pidPath,
      isRunning: isProcessAlive,
      readPid: readPidFile,
      unlinkPid: unlinkPidFile,
      queryProcess: queryProcessIdentity,
      kill: killProcess,
      expected,
    });
    if (result.killed && result.pid) {
      // 等待旧进程释放端口后再继续启动
      await waitForProcessExit(result.pid);
    }
    // 有实际动作或查询异常时输出日志便于排查
    if (result.killed || result.skipReason === 'name-query-failed') {
      aria2Logger.info('[Yuna-Aria2] stale engine process cleanup:', result);
    }
  } catch (err) {
    aria2Logger.warn('[Yuna-Aria2] stale engine process cleanup failed:', err);
  }
};
