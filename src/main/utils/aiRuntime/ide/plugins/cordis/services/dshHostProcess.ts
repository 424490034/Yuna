/**
 * dshHostProcess — 宿主 Node 后台命令接入官方 subprocess / jobs。
 *
 * 服务已挂载时，命令解析、进程树回收和输出保留由官方服务承担；任务同时
 * 登记到 ctx.jobs，从而获得统一的任务 ID、等待、取消与终态事件。未挂载
 * 服务（单测、启动早期）返回 null，由调用方保留原有执行回落。
 */
import path from 'node:path';

import { TextRetainer } from '@deepseek-ai/dsh-output-retention';

import { getDshBoundRootContext } from './dshSessionCompat';

/** 官方 subprocess 收集输出的增量读取面。 */
interface DshOutputReader {
  readFrom(fromByte: number): { text: string; nextOffset: number; lossy: boolean; spillPath?: string };
}

/** 官方 subprocess 句柄的最小结构面。 */
interface DshSubprocessHandle {
  readonly stdin?: unknown;
  readonly stdout?: unknown;
  readonly stderr?: unknown;
  readonly control?: unknown;
  readonly collected: {
    readonly stdout?: DshOutputReader;
    readonly stderr?: DshOutputReader;
  };
  readonly done: Promise<{ exitCode: number | null; signal: string | null }>;
  terminate(): void;
  waitForExit(signal?: AbortSignal): Promise<boolean>;
}

/** 官方 subprocess 服务最小结构面。 */
interface DshSubprocessRuntime {
  resolveExecutable(
    command: string,
    env?: Readonly<Record<string, string>>,
    signal?: AbortSignal,
  ): Promise<string>;
  spawn(spec: Record<string, unknown>): DshSubprocessHandle;
}

/** 官方 jobs 注册表最小结构面。 */
interface DshJobRegistry {
  start(spec: Record<string, unknown>): string;
  wait(id: string, timeoutMs: number, caller?: string, signal?: AbortSignal): Promise<unknown>;
  remove(id: string, caller?: string): void;
  attachController?(name: string): () => void;
}

/** 宿主命令执行入参。 */
export interface DshHostProcessInput {
  /** 任务类型，同时是 jobs 任务 ID 前缀 */
  kind: string;
  /** 模型与日志可见的一行标签 */
  label: string;
  /** 可执行文件或 PATH 名称 */
  command: string;
  /** 参数数组，禁止隐式 shell 解释 */
  args?: readonly string[];
  /** 子进程工作目录 */
  cwd: string;
  /** 显式环境变量，合并到官方脱敏后的父环境 */
  env?: NodeJS.ProcessEnv;
  /** 超时时间；超时通过 subprocess 信号回收完整进程树 */
  timeoutMs?: number;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 退出后执行清理前可达 grace，默认 2000ms */
  graceMs?: number;
  /** 单流内存收集上限，默认 1MiB */
  maxOutputBytes?: number;
  /** 是否在任务结束并结算后保留 jobs 记录 */
  retainJob?: boolean;
  /** 进程句柄可供取消的启动回调 */
  onSpawn?: (handle: { terminate(): void }) => void;
  /** 标准输出增量回调 */
  onStdout?: (chunk: string) => void;
  /** 标准错误增量回调 */
  onStderr?: (chunk: string) => void;
}

/** 宿主命令执行结果。 */
export interface DshHostProcessResult {
  /** jobs 任务 ID；官方 jobs 未就绪时缺省 */
  jobId?: string;
  /** 退出码 */
  exitCode: number | null;
  /** 终止信号 */
  signal: string | null;
  /** 标准输出尾部 */
  stdout: string;
  /** 标准错误尾部 */
  stderr: string;
  /** 输出是否因收集上限丢失前缀 */
  stdoutTruncated: boolean;
  /** 错误输出是否因收集上限丢失前缀 */
  stderrTruncated: boolean;
  /** 是否由超时触发终止 */
  timedOut: boolean;
  /** 是否由外部信号触发终止 */
  aborted: boolean;
}

/** 读取根上下文上的 Cordis 服务，兼容直接属性与 get 两种访问面。 */
function readService<T>(ctx: unknown, key: string): T | undefined {
  if (!ctx || typeof ctx !== 'object') {
    return undefined;
  }
  const record = ctx as Record<string, unknown>;
  const direct = record[key];
  if (direct !== undefined) {
    return direct as T;
  }
  const get = record.get;
  if (typeof get === 'function') {
    const value = get.call(ctx, key);
    return value === undefined ? undefined : (value as T);
  }
  return undefined;
}

/** 读取当前根 Context 的官方进程与任务服务。 */
export function getDshHostProcessServices(): {
  subprocess: DshSubprocessRuntime;
  jobs?: DshJobRegistry;
} | null {
  const ctx = getDshBoundRootContext();
  const subprocess = readService<DshSubprocessRuntime>(ctx, 'subprocess');
  if (!subprocess || typeof subprocess.spawn !== 'function' || typeof subprocess.resolveExecutable !== 'function') {
    return null;
  }
  const jobs = readService<DshJobRegistry>(ctx, 'jobs');
  return {
    subprocess,
    ...(jobs && typeof jobs.start === 'function' ? { jobs } : {}),
  };
}

/** 向官方 jobs 注册表挂接宿主全局控制器，保证进程内任务可被收集。 */
export function attachDshHostJobController(ctx: unknown): void {
  const jobs = readService<DshJobRegistry>(ctx, 'jobs');
  if (!jobs || typeof jobs.attachController !== 'function') {
    return;
  }
  try {
    const dispose = jobs.attachController('yuna-host-runtime');
    const effect = (ctx as { effect?: (callback: () => () => void, name?: string) => unknown }).effect;
    if (typeof effect === 'function') {
      effect.call(ctx, () => dispose, 'cordis: yuna host jobs controller');
    }
  } catch {
    // info 重复挂接或服务已销毁时不影响宿主其余初始化
  }
}

/** 解析可执行路径并把环境键收窄为字符串记录。 */
async function resolveCommand(
  runtime: DshSubprocessRuntime,
  input: DshHostProcessInput,
  signal: AbortSignal,
): Promise<{ executable: string; env: Record<string, string> }> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.env ?? {})) {
    if (typeof value === 'string') {
      env[key] = value;
    }
  }
  const executable = await runtime.resolveExecutable(input.command, env, signal);
  return { executable: path.normalize(executable), env };
}

/** 统一汇总输出读取器、增量回调与尾部保留。 */
function createOutputPump(
  handle: DshSubprocessHandle,
  input: DshHostProcessInput,
): {
  poll(): void;
  finish(): { stdout: string; stderr: string; stdoutTruncated: boolean; stderrTruncated: boolean };
} {
  const maxBytes = Math.max(1024, input.maxOutputBytes ?? 1024 * 1024);
  let stdoutOffset = 0;
  let stderrOffset = 0;
  const stdoutRetainer = new TextRetainer({ kind: 'tail', maxBytes });
  const stderrRetainer = new TextRetainer({ kind: 'tail', maxBytes });
  let stdoutTruncated = false;
  let stderrTruncated = false;

  const drain = (
    reader: DshOutputReader | undefined,
    offset: number,
    onChunk: ((chunk: string) => void) | undefined,
    append: (chunk: string) => void,
  ): { offset: number; truncated: boolean } => {
    if (!reader) {
      return { offset, truncated: false };
    }
    try {
      const read = reader.readFrom(offset);
      if (read.text) {
        append(read.text);
        onChunk?.(read.text);
      }
      return { offset: read.nextOffset, truncated: read.lossy };
    } catch {
      return { offset, truncated: false };
    }
  };

  return {
    poll(): void {
      const out = drain(
        handle.collected.stdout,
        stdoutOffset,
        input.onStdout,
        (chunk) => {
          stdoutTruncated = stdoutRetainer.push(chunk).truncated || stdoutTruncated;
        },
      );
      stdoutOffset = out.offset;
      stdoutTruncated = stdoutTruncated || out.truncated;
      const err = drain(
        handle.collected.stderr,
        stderrOffset,
        input.onStderr,
        (chunk) => {
          stderrTruncated = stderrRetainer.push(chunk).truncated || stderrTruncated;
        },
      );
      stderrOffset = err.offset;
      stderrTruncated = stderrTruncated || err.truncated;
    },
    finish() {
      this.poll();
      const retainedStdout = stdoutRetainer.finish();
      const retainedStderr = stderrRetainer.finish();
      return {
        stdout: retainedStdout.text,
        stderr: retainedStderr.text,
        stdoutTruncated: stdoutTruncated || retainedStdout.truncated,
        stderrTruncated: stderrTruncated || retainedStderr.truncated,
      };
    },
  };
}

/** 把官方 subprocess 句柄注册为 jobs 任务并执行到结束。 */
async function executeRegisteredJob(input: {
  runtime: DshSubprocessRuntime;
  jobs: DshJobRegistry;
  spec: DshHostProcessInput;
  executable: string;
  env: Record<string, string>;
  signal: AbortSignal;
  timedOut: () => boolean;
  aborted: () => boolean;
}): Promise<DshHostProcessResult> {
  const { runtime, jobs, spec, executable, env, signal, timedOut, aborted } = input;
  let handle: DshSubprocessHandle | undefined;
  let pump: ReturnType<typeof createOutputPump> | undefined;
  let cancelled = false;

  const collect = { maxBytes: Math.max(1024, spec.maxOutputBytes ?? 1024 * 1024) };
  const jobId = jobs.start({
    kind: spec.kind,
    label: spec.label,
    outputLimitBytes: 64 * 1024,
    output: [
      {
        channel: 'stdout',
        read: (fromByte: number) =>
          handle?.collected.stdout?.readFrom(fromByte) ?? {
            text: '',
            nextOffset: fromByte,
            lossy: false,
          },
      },
      {
        channel: 'stderr',
        read: (fromByte: number) =>
          handle?.collected.stderr?.readFrom(fromByte) ?? {
            text: '',
            nextOffset: fromByte,
            lossy: false,
          },
      },
    ],
    run: () => {
      handle = runtime.spawn({
        argv: [executable, ...(spec.args ?? [])],
        cwd: spec.cwd,
        stdio: {
          stdin: 'ignore',
          stdout: collect,
          stderr: collect,
        },
        graceMs: Math.max(100, spec.graceMs ?? 2000),
        signal,
        env,
      });
      pump = createOutputPump(handle, spec);
      spec.onSpawn?.(handle);
      const live = handle;
      const done = live.done.then(
        (outcome) => ({
          status: cancelled || outcome.exitCode !== 0 ? ('failed' as const) : ('completed' as const),
          exitCode: outcome.exitCode,
          detail:
            outcome.signal !== null
              ? `signal: ${outcome.signal}`
              : outcome.exitCode !== 0
                ? `exit code: ${String(outcome.exitCode)}`
                : undefined,
        }),
        (error: unknown) => ({
          status: 'failed' as const,
          detail: error instanceof Error ? error.message : String(error),
        }),
      );
      return {
        cancel: () => {
          cancelled = true;
          live.terminate();
        },
        done,
      };
    },
  });

  if (!handle || !pump) {
    throw new Error('dsh jobs failed to start subprocess');
  }
  const activeHandle: DshSubprocessHandle = handle;
  const activePump = pump;
  const timer = setInterval(() => activePump.poll(), 50);
  timer.unref?.();
  try {
    const outcome = await activeHandle.done;
    clearInterval(timer);
    const output = activePump.finish();
    if (!spec.retainJob) {
      try {
        await jobs.wait(jobId, 5000);
        jobs.remove(jobId);
      } catch {
        // info jobs 结算竞态不影响已经完成的命令结果
      }
    }
    return {
      jobId,
      exitCode: outcome.exitCode,
      signal: outcome.signal,
      stdout: output.stdout,
      stderr: output.stderr,
      stdoutTruncated: output.stdoutTruncated,
      stderrTruncated: output.stderrTruncated,
      timedOut: timedOut(),
      aborted: aborted(),
    };
  } finally {
    clearInterval(timer);
  }
}

/** 不经过 jobs 的直接进程执行，供 jobs 服务未挂载时使用。 */
async function executeDirectProcess(input: {
  runtime: DshSubprocessRuntime;
  spec: DshHostProcessInput;
  executable: string;
  env: Record<string, string>;
  signal: AbortSignal;
  timedOut: () => boolean;
  aborted: () => boolean;
}): Promise<DshHostProcessResult> {
  const { runtime, spec, executable, env, signal, timedOut, aborted } = input;
  const collect = { maxBytes: Math.max(1024, spec.maxOutputBytes ?? 1024 * 1024) };
  const handle = runtime.spawn({
    argv: [executable, ...(spec.args ?? [])],
    cwd: spec.cwd,
    stdio: {
      stdin: 'ignore',
      stdout: collect,
      stderr: collect,
    },
    graceMs: Math.max(100, spec.graceMs ?? 2000),
    signal,
    env,
  });
  const pump = createOutputPump(handle, spec);
  spec.onSpawn?.(handle);
  const timer = setInterval(() => pump.poll(), 50);
  timer.unref?.();
  try {
    const outcome = await handle.done;
    const output = pump.finish();
    return {
      exitCode: outcome.exitCode,
      signal: outcome.signal,
      stdout: output.stdout,
      stderr: output.stderr,
      stdoutTruncated: output.stdoutTruncated,
      stderrTruncated: output.stderrTruncated,
      timedOut: timedOut(),
      aborted: aborted(),
    };
  } finally {
    clearInterval(timer);
  }
}

/**
 * 执行一个宿主 Node 命令并优先登记到官方 jobs。
 * 官方服务未挂载或可执行文件无法由官方解析时返回 null，供调用方回落原执行器。
 */
export async function tryRunDshHostProcess(
  spec: DshHostProcessInput,
): Promise<DshHostProcessResult | null> {
  const services = getDshHostProcessServices();
  if (!services) {
    return null;
  }

  const controller = new AbortController();
  let timedOut = false;
  let aborted = false;
  const abortFromCaller = (): void => {
    aborted = true;
    controller.abort(spec.signal?.reason);
  };
  if (spec.signal?.aborted) {
    abortFromCaller();
  } else {
    spec.signal?.addEventListener('abort', abortFromCaller, { once: true });
  }
  const timeout = spec.timeoutMs && spec.timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true;
        controller.abort(new Error(`dsh host process timeout after ${spec.timeoutMs}ms`));
      }, spec.timeoutMs)
    : undefined;
  timeout?.unref?.();

  try {
    let resolved: { executable: string; env: Record<string, string> };
    try {
      resolved = await resolveCommand(services.subprocess, spec, controller.signal);
    } catch {
      return null;
    }
    const common = {
      runtime: services.subprocess,
      spec,
      ...resolved,
      signal: controller.signal,
      timedOut: () => timedOut,
      aborted: () => aborted,
    };
    if (services.jobs) {
      try {
        return await executeRegisteredJob({ ...common, jobs: services.jobs });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('JOB_CONTROLLER_UNAVAILABLE')) {
          throw error;
        }
      }
    }
    return await executeDirectProcess(common);
  } finally {
    spec.signal?.removeEventListener('abort', abortFromCaller);
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}


/** 外部生命周期任务登记结果。 */
export interface DshHostJobRegistration {
  /** jobs 任务 ID */
  id: string;
  /** 追加标准输出文本 */
  append(text: string, channel?: 'stdout' | 'stderr'): void;
  /** 更新当前阶段 */
  updateProgress(line: string): void;
}

/** 外部任务登记入参。 */
export interface RegisterDshHostJobInput {
  /** 任务类型 */
  kind: string;
  /** 一行标签 */
  label: string;
  /** 请求取消 */
  cancel(reason?: string): void;
  /** 资源释放并完成后 resolve */
  done: Promise<{ status: 'completed' | 'killed' | 'failed'; detail?: string; exitCode?: number; result?: string }>;
}

/** 把已有异步任务挂到官方 jobs 注册表，便于统一观察和取消。 */
export function registerDshHostJob(input: RegisterDshHostJobInput): DshHostJobRegistration | null {
  const jobs = getDshHostProcessServices()?.jobs;
  if (!jobs) {
    return null;
  }
  let handle: {
    append(text: string, options?: { channel?: 'stdout' | 'stderr' }): void;
    updateProgress(line: string): void;
  } | undefined;
  try {
    const id = jobs.start({
      kind: input.kind,
      label: input.label,
      output: [],
      run: (jobHandle: typeof handle) => {
        handle = jobHandle;
        return {
          cancel: input.cancel,
          done: input.done,
        };
      },
    });
    return {
      id,
      append: (text, channel) => handle?.append(text, channel ? { channel } : undefined),
      updateProgress: (line) => handle?.updateProgress(line),
    };
  } catch {
    return null;
  }
}

/** 任务已结算后释放临时 jobs 记录，避免一次性安装任务长期常驻。 */
export function releaseDshHostJob(id: string | undefined): void {
  if (!id) {
    return;
  }
  const jobs = getDshHostProcessServices()?.jobs;
  if (!jobs) {
    return;
  }
  void jobs.wait(id, 5000).then(
    () => {
      try {
        jobs.remove(id);
      } catch {
        // info 已被服务销毁或预先移除，无需重复处理
      }
    },
    () => undefined,
  );
}
