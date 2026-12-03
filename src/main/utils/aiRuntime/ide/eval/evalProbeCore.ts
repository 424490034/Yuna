import { spawn } from 'node:child_process';

import { killProcessTree } from './processTreeKillCore';
import type { ProcessTreeKillDeps } from './processTreeKillCore';

// 探针子进程最小接口
export interface ProbeChild {
  pid?: number;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  once(event: 'spawn', listener: () => void): unknown;
  once(
    event: 'exit',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
  once(event: 'error', listener: (error: Error) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

// 探针启动选项
export interface ProbeSpawnOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  shell: false;
  windowsHide: boolean;
  stdio: 'ignore';
  detached: boolean;
}

// 可注入的探针启动函数
export type ProbeSpawn = (
  command: string,
  args: readonly string[],
  options: ProbeSpawnOptions,
) => ProbeChild;

// 单次探针结果
export type ProbeOutcome =
  | { status: 'ok'; code: number | null }
  | { status: 'timeout' }
  | { status: 'aborted' }
  | { status: 'missing' }
  | { status: 'failed'; code: number | null; error: string | null };

// 有界探针参数
export interface RunBoundedProbeOptions {
  command: string;
  args?: readonly string[];
  timeoutMs: number;
  signal?: AbortSignal;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  spawn?: ProbeSpawn;
  killDeps?: ProcessTreeKillDeps;
  platform?: NodeJS.Platform;
}

// 候选解释器
export interface ProbeCandidate {
  command: string;
  args?: readonly string[];
}

// 候选探针参数
export interface ProbeCandidatesOptions {
  candidates: readonly ProbeCandidate[];
  timeoutMs: number;
  // 所有候选共享的总预算
  deadlineMs?: number;
  signal?: AbortSignal;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  spawn?: ProbeSpawn;
  killDeps?: ProcessTreeKillDeps;
  platform?: NodeJS.Platform;
  now?: () => number;
  // 探针通过后的确认步骤，返回 false 或抛错则继续下一候选
  confirm?: (candidate: ProbeCandidate) => Promise<boolean> | boolean;
}

// 单个候选尝试记录
export interface ProbeAttempt {
  candidate: ProbeCandidate;
  outcome: ProbeOutcome;
}

// 候选探针汇总结果
export interface ProbeCandidatesResult {
  candidate: ProbeCandidate | null;
  outcome: ProbeOutcome;
  attempts: ProbeAttempt[];
}

// 默认探针启动实现
const defaultProbeSpawn: ProbeSpawn = (command, args, options) =>
  spawn(command, [...args], options) as unknown as ProbeChild;

// 判定子进程是否已退出
function isChildExited(child: ProbeChild | null): boolean {
  return child !== null && (child.exitCode !== null || child.signalCode !== null);
}

// 归一化探针启动错误
function classifyProbeError(error: unknown): ProbeOutcome {
  const code =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown }).code
      : undefined;
  if (code === 'ENOENT') {
    return { status: 'missing' };
  }
  return {
    status: 'failed',
    code: null,
    error: error instanceof Error ? error.message : String(error),
  };
}

// 启动一次有界探针，超时或取消时终止进程树
export async function runBoundedProbe(
  options: RunBoundedProbeOptions,
): Promise<ProbeOutcome> {
  if (options.signal?.aborted) {
    return { status: 'aborted' };
  }
  const timeoutMs = Math.max(1, options.timeoutMs);
  const platform = options.platform ?? process.platform;
  const spawnFn = options.spawn ?? defaultProbeSpawn;
  const spawnOptions: ProbeSpawnOptions = {
    cwd: options.cwd,
    env: options.env,
    shell: false,
    windowsHide: true,
    stdio: 'ignore',
    detached: platform !== 'win32',
  };
  return new Promise<ProbeOutcome>((resolve) => {
    let settled = false;
    let child: ProbeChild | null = null;
    let timer: NodeJS.Timeout | null = null;
    let onAbort: (() => void) | null = null;
    // 清理定时器与取消监听
    const cleanup = (): void => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (onAbort && options.signal) {
        options.signal.removeEventListener('abort', onAbort);
        onAbort = null;
      }
    };
    // 只结算一次
    const finish = (outcome: ProbeOutcome): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(outcome);
    };
    // 终止探针进程树，失败时直杀
    const terminate = async (): Promise<void> => {
      const pid = child?.pid;
      if (typeof pid === 'number' && pid > 0) {
        await killProcessTree(
          { pid, isExited: () => isChildExited(child) },
          options.killDeps,
        ).catch(() => undefined);
        return;
      }
      try {
        child?.kill('SIGKILL');
      } catch {
        // 进程已不存在时忽略
      }
    };
    let spawned: ProbeChild;
    try {
      spawned = spawnFn(options.command, options.args ?? [], spawnOptions);
    } catch (error) {
      finish(classifyProbeError(error));
      return;
    }
    child = spawned;
    spawned.once('error', (error) => finish(classifyProbeError(error)));
    spawned.once('exit', (code, exitSignal) => {
      if (code === 0) {
        finish({ status: 'ok', code });
        return;
      }
      finish({
        status: 'failed',
        code,
        error: exitSignal ? `signal=${exitSignal}` : null,
      });
    });
    timer = setTimeout(() => {
      void terminate().finally(() => finish({ status: 'timeout' }));
    }, timeoutMs);
    if (options.signal) {
      onAbort = () => {
        void terminate().finally(() => finish({ status: 'aborted' }));
      };
      options.signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

// 依次探测候选解释器，共享同一总预算
export async function probeCandidates(
  options: ProbeCandidatesOptions,
): Promise<ProbeCandidatesResult> {
  const now = options.now ?? Date.now;
  const deadlineAt = now() + Math.max(1, options.deadlineMs ?? options.timeoutMs);
  const attempts: ProbeAttempt[] = [];
  let lastOutcome: ProbeOutcome = { status: 'missing' };
  for (const candidate of options.candidates) {
    if (options.signal?.aborted) {
      return { candidate: null, outcome: { status: 'aborted' }, attempts };
    }
    const remaining = deadlineAt - now();
    if (remaining <= 0) {
      return { candidate: null, outcome: { status: 'timeout' }, attempts };
    }
    const outcome = await runBoundedProbe({
      command: candidate.command,
      args: candidate.args,
      timeoutMs: Math.min(Math.max(1, options.timeoutMs), remaining),
      signal: options.signal,
      cwd: options.cwd,
      env: options.env,
      spawn: options.spawn,
      killDeps: options.killDeps,
      platform: options.platform,
    });
    lastOutcome = outcome;
    attempts.push({ candidate, outcome });
    if (outcome.status === 'aborted') {
      return { candidate: null, outcome, attempts };
    }
    if (outcome.status !== 'ok') {
      continue;
    }
    if (!options.confirm) {
      return { candidate, outcome, attempts };
    }
    try {
      if (await options.confirm(candidate)) {
        return { candidate, outcome, attempts };
      }
      lastOutcome = { status: 'failed', code: null, error: '候选确认失败' };
    } catch (error) {
      lastOutcome = {
        status: 'failed',
        code: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  return { candidate: null, outcome: lastOutcome, attempts };
}
