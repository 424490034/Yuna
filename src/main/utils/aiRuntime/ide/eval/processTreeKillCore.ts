import { spawn as spawnProcess } from 'node:child_process';
import fs from 'node:fs';

// 进程树终止方式
export type ProcessTreeKillMode = 'native' | 'taskkill' | 'group' | 'direct';

// 进程启动标识，用于 pid 复用保护
export interface ProcessIdentity {
  pid: number;
  // 进程启动标记，null 表示当前平台无法读取
  marker: string | null;
}

// 进程树终止目标
export interface ProcessTreeTarget {
  pid: number | undefined;
  // 目标是否已退出，避免 pid 复用后误杀
  isExited?: () => boolean;
  // 目标启动标识，用于复用保护
  identity?: ProcessIdentity;
}

// 进程树终止结果
export interface ProcessTreeKillResult {
  pid: number | null;
  attempted: boolean;
  mode: ProcessTreeKillMode | null;
  skippedReason: 'invalid-pid' | 'already-exited' | 'pid-reused' | null;
  error: string | null;
}

// 可注入的终止依赖
export interface ProcessTreeKillDeps {
  platform: NodeJS.Platform;
  readIdentity: (pid: number) => ProcessIdentity | null;
  killPid: (pid: number, signal: NodeJS.Signals | 0) => boolean;
  killGroup: (pid: number, signal: NodeJS.Signals) => void;
  runTaskkill: (pid: number) => Promise<boolean>;
  runNativeKillTree: (pid: number) => Promise<boolean>;
  wait: (ms: number) => Promise<void>;
}

// 可回收子进程最小接口
export interface ReapableChild {
  pid?: number;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  once(
    event: 'exit',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
  removeListener(
    event: 'exit',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
}

// 回收子进程选项
export interface ReapChildOptions {
  timeoutMs?: number;
  killGraceMs?: number;
  signal?: AbortSignal;
  deps?: ProcessTreeKillDeps;
}

// 回收子进程结果
export interface ReapChildResult {
  exited: boolean;
  timedOut: boolean;
  killed: boolean;
  code: number | null;
  signal: NodeJS.Signals | null;
}

// 默认回收等待上限
const DEFAULT_REAP_TIMEOUT_MS = 5000;
// 终止后的退出宽限
const DEFAULT_KILL_GRACE_MS = 1000;
// 原生终止后的存活确认等待
const NATIVE_VERIFY_DELAY_MS = 20;

// 原生进程能力最小面
interface NativeProcessApi {
  killTree?: (pid: number) => unknown;
  killProcessFamily?: (pid: number) => unknown;
}

// 原生进程能力懒加载缓存
let nativeProcessApiPromise: Promise<NativeProcessApi | null> | null = null;

// 延迟等待
function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

// 判定进程是否仍存活
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// 读取进程启动标识，Linux 用 /proc 启动时间，其余平台暂不可用
export function readProcessIdentity(pid: number): ProcessIdentity | null {
  if (process.platform !== 'linux') {
    return null;
  }
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const close = stat.lastIndexOf(')');
    const fields = stat.slice(close + 2).split(' ');
    return { pid, marker: fields[19] ?? null };
  } catch {
    return null;
  }
}

// 懒加载原生进程终止能力，任何失败都返回 null 以便回退
function loadNativeProcessApi(): Promise<NativeProcessApi | null> {
  if (!nativeProcessApiPromise) {
    nativeProcessApiPromise = (async (): Promise<NativeProcessApi | null> => {
      try {
        const nativesModule = await import('../chat/commit/ideNativesVcs');
        const natives = await nativesModule.loadIdeNatives();
        const api = (natives as unknown as { Process?: NativeProcessApi }).Process;
        if (!api) {
          return null;
        }
        if (typeof api.killTree !== 'function' && typeof api.killProcessFamily !== 'function') {
          return null;
        }
        return api;
      } catch {
        return null;
      }
    })();
  }
  return nativeProcessApiPromise;
}

// 调用原生进程树终止并确认进程已退出
async function runNativeKillTree(pid: number): Promise<boolean> {
  const api = await loadNativeProcessApi();
  if (!api) {
    return false;
  }
  try {
    if (typeof api.killTree === 'function') {
      await Promise.resolve(api.killTree(pid));
    } else if (typeof api.killProcessFamily === 'function') {
      await Promise.resolve(api.killProcessFamily(pid));
    } else {
      return false;
    }
  } catch {
    return false;
  }
  await delay(NATIVE_VERIFY_DELAY_MS);
  return !isProcessAlive(pid);
}

// 通过 taskkill 终止 Windows 进程树
function runTaskkill(pid: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    // 只结算一次
    const finish = (value: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
    };
    try {
      const child = spawnProcess('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      child.once('error', () => finish(false));
      child.once('exit', (code) => finish(code === 0 || code === 128));
    } catch {
      finish(false);
    }
  });
}

// 创建默认终止依赖
export function createDefaultKillDeps(): ProcessTreeKillDeps {
  return {
    platform: process.platform,
    readIdentity: readProcessIdentity,
    killPid: (pid, signal) => process.kill(pid, signal),
    killGroup: (pid, signal) => {
      process.kill(-pid, signal);
    },
    runTaskkill,
    runNativeKillTree,
    wait: delay,
  };
}

// 终止进程树，按原生、平台、直杀顺序回退
export async function killProcessTree(
  target: number | ProcessTreeTarget,
  deps: ProcessTreeKillDeps = createDefaultKillDeps(),
): Promise<ProcessTreeKillResult> {
  const resolved = typeof target === 'number' ? { pid: target } : target;
  const pid = resolved.pid;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
    return { pid: null, attempted: false, mode: null, skippedReason: 'invalid-pid', error: null };
  }
  if (resolved.isExited?.()) {
    return { pid, attempted: false, mode: null, skippedReason: 'already-exited', error: null };
  }
  if (resolved.identity) {
    const current = deps.readIdentity(pid);
    if (current && current.marker !== resolved.identity.marker) {
      return { pid, attempted: false, mode: null, skippedReason: 'pid-reused', error: null };
    }
  }
  try {
    if (await deps.runNativeKillTree(pid)) {
      return { pid, attempted: true, mode: 'native', skippedReason: null, error: null };
    }
  } catch {
    // 原生能力不可用时继续回退
  }
  if (deps.platform === 'win32') {
    try {
      if (await deps.runTaskkill(pid)) {
        return { pid, attempted: true, mode: 'taskkill', skippedReason: null, error: null };
      }
    } catch {
      // taskkill 不可用时继续回退
    }
  } else {
    try {
      deps.killGroup(pid, 'SIGKILL');
      return { pid, attempted: true, mode: 'group', skippedReason: null, error: null };
    } catch {
      // 进程组终止失败时继续回退
    }
  }
  try {
    deps.killPid(pid, 'SIGKILL');
    return { pid, attempted: true, mode: 'direct', skippedReason: null, error: null };
  } catch (error) {
    return {
      pid,
      attempted: true,
      mode: 'direct',
      skippedReason: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// 等待子进程退出、超时或取消
type ExitOutcome =
  | { kind: 'exit'; code: number | null; signal: NodeJS.Signals | null }
  | { kind: 'timeout' }
  | { kind: 'aborted' };

// 等待子进程退出结果
function waitForExit(
  child: ReapableChild,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ExitOutcome> {
  return new Promise<ExitOutcome>((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    let onAbort: (() => void) | null = null;
    // 结束等待并清理监听
    const finish = (outcome: ExitOutcome): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      if (onAbort && signal) {
        signal.removeEventListener('abort', onAbort);
      }
      child.removeListener('exit', onExit);
      resolve(outcome);
    };
    // 子进程退出回调
    const onExit = (code: number | null, exitSignal: NodeJS.Signals | null): void => {
      finish({ kind: 'exit', code, signal: exitSignal });
    };
    child.once('exit', onExit);
    timer = setTimeout(() => finish({ kind: 'timeout' }), Math.max(1, timeoutMs));
    if (signal) {
      if (signal.aborted) {
        finish({ kind: 'aborted' });
        return;
      }
      onAbort = () => finish({ kind: 'aborted' });
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

// 回收子进程：超时或取消时终止进程树并等待退出
export async function reapChild(
  child: ReapableChild,
  options: ReapChildOptions = {},
): Promise<ReapChildResult> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return {
      exited: true,
      timedOut: false,
      killed: false,
      code: child.exitCode ?? null,
      signal: child.signalCode ?? null,
    };
  }
  const deps = options.deps ?? createDefaultKillDeps();
  const outcome = await waitForExit(
    child,
    options.timeoutMs ?? DEFAULT_REAP_TIMEOUT_MS,
    options.signal,
  );
  if (outcome.kind === 'exit') {
    return {
      exited: true,
      timedOut: false,
      killed: false,
      code: outcome.code,
      signal: outcome.signal,
    };
  }
  const target: ProcessTreeTarget = {
    pid: child.pid,
    isExited: () => child.exitCode !== null || child.signalCode !== null,
  };
  await killProcessTree(target, deps);
  const grace = await waitForExit(child, options.killGraceMs ?? DEFAULT_KILL_GRACE_MS);
  return {
    exited: grace.kind === 'exit',
    timedOut: outcome.kind === 'timeout',
    killed: true,
    code: grace.kind === 'exit' ? grace.code : child.exitCode ?? null,
    signal: grace.kind === 'exit' ? grace.signal : child.signalCode ?? null,
  };
}
