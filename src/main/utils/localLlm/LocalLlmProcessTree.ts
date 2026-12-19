import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { createRequire } from 'node:module';
import type { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

/**
 * 本地 LLM 引擎进程树管理。
 *
 * Windows 下启动后立即把子进程加入带 JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE 的 Job Object，
 * 终止时调用 TerminateJobObject 并轮询 ActiveProcesses 直到为零，最后释放 Job 句柄；
 * 其他平台以独立进程组启动并用进程组信号终止。原生绑定加载失败时退化为 taskkill /T /F。
 */

// 子进程启动器类型，便于单测注入
export type LocalLlmSpawnProcess = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

// 进程退出信息
export interface LocalLlmProcessExitInfo {
  // 退出码，信号终止时为 null
  code: number | null;
  // 终止信号，正常退出时为 null
  signal: NodeJS.Signals | null;
}

// 进程树启动参数
export interface LocalLlmProcessTreeStartInput {
  // 可执行文件路径
  command: string;
  // 命令行参数，不包含令牌
  args: readonly string[];
  // 工作目录
  cwd: string;
  // 完整环境变量，令牌只通过环境变量传递
  env: NodeJS.ProcessEnv;
}

// 进程树外部依赖，未提供时使用真实实现
export interface LocalLlmProcessTreeDeps {
  // 目标平台，缺省为当前平台
  platform?: NodeJS.Platform;
  // 子进程启动器
  spawnProcess?: LocalLlmSpawnProcess;
  // 作业对象工厂；返回 null 表示该平台不使用作业对象
  createJob?: () => Promise<LocalLlmJobPort | null>;
  // 按 pid 发送信号
  killPid?: (pid: number, signal?: NodeJS.Signals | number) => boolean;
  // 强制结束进程树的系统调用
  taskkill?: (pid: number) => Promise<void>;
  // 时钟
  now?: () => number;
  // 等待
  sleep?: (ms: number) => Promise<void>;
  // 终止等待上限（毫秒）
  terminateTimeoutMs?: number;
  // 终止状态轮询间隔（毫秒）
  pollIntervalMs?: number;
}

// 作业对象端口，屏蔽 Windows 原生调用以便单测注入
export interface LocalLlmJobPort {
  // 把指定 pid 加入作业
  assign(pid: number): void;
  // 终止作业内的全部进程
  terminate(): void;
  // 查询作业内仍然存活的进程数
  activeProcessCount(): number;
  // 关闭作业句柄，触发 kill-on-close 兜底
  close(): void;
}

// Supervisor 持有的进程树句柄
export interface LocalLlmProcessTreeHandle {
  // 子进程 pid
  readonly pid: number;
  // 标准输出流；用于读取握手
  readonly stdout: Readable | null;
  // 标准错误流；内部仅排空，不记录原文
  readonly stderr: Readable | null;
  // 子进程退出 Promise
  readonly exited: Promise<LocalLlmProcessExitInfo>;
  // 子进程是否仍存活
  isAlive(): boolean;
  // 终止整棵进程树并释放句柄
  terminate(): Promise<void>;
  // 子进程自然退出后释放残留资源
  release(): Promise<void>;
}

// 按 pid 终止已有进程树的入参
export interface LocalLlmTerminatePidInput {
  // 要终止的进程 pid
  pid: number;
  // 目标平台
  platform?: NodeJS.Platform;
  // 等待进程消失的上限（毫秒）
  timeoutMs?: number;
  // 轮询间隔（毫秒）
  pollIntervalMs?: number;
  // 存活探测
  isProcessAlive?: (pid: number) => boolean;
  // 发送信号
  killPid?: (pid: number, signal?: NodeJS.Signals | number) => boolean;
  // 强制结束进程树
  taskkill?: (pid: number) => Promise<void>;
  // 时钟
  now?: () => number;
  // 等待
  sleep?: (ms: number) => Promise<void>;
}

// 默认终止等待上限（毫秒）
const DEFAULT_TERMINATE_TIMEOUT_MS = 5000;

// 默认轮询间隔（毫秒）
const DEFAULT_POLL_INTERVAL_MS = 25;

// 作业对象：关闭最后一个句柄时终止全部成员
const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

// 作业对象扩展限制信息类编号
const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS = 9;

// x64 作业对象扩展限制信息字节数
const JOB_OBJECT_EXTENDED_LIMIT_SIZE = 144;

// 扩展限制信息中 LimitFlags 字段的偏移
const JOB_OBJECT_EXTENDED_LIMIT_FLAGS_OFFSET = 16;

// 作业对象基础统计信息类编号
const JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION_CLASS = 1;

// x64 作业对象基础统计信息字节数
const JOB_OBJECT_BASIC_ACCOUNTING_SIZE = 48;

// 基础统计信息中 ActiveProcesses 字段的偏移
const JOB_OBJECT_BASIC_ACCOUNTING_ACTIVE_OFFSET = 40;

// OpenProcess 需要的最小权限：设置配额、终止、查询
const PROCESS_ASSIGN_ACCESS = 0x0100 | 0x0001 | 0x0400;

// 默认子进程启动器
const defaultSpawn: LocalLlmSpawnProcess = (command, args, options) =>
  nodeSpawn(command, [...args], options);

// 系统 taskkill 可执行文件名
const TASKKILL_COMMAND = 'taskkill';

// 原生绑定加载结果，首次成功后复用
let nativeJobBindings: Promise<LocalLlmWin32JobBindings> | null = null;

// Win32 绑定中与作业对象相关的调用子集
interface LocalLlmWin32JobBindings {
  // 创建匿名作业对象
  createJobObjectW(attributes: null, name: null): unknown;
  // 设置作业对象扩展限制信息
  setInformationJobObject(
    job: unknown,
    informationClass: number,
    information: Buffer,
    length: number,
  ): number;
  // 把进程加入作业对象
  assignProcessToJobObject(job: unknown, process: unknown): number;
  // 终止作业对象内全部进程
  terminateJobObject(job: unknown, exitCode: number): number;
  // 查询作业对象统计信息
  queryInformationJobObject(
    job: unknown,
    informationClass: number,
    information: Buffer,
    length: number,
    returnLength: null,
  ): number;
  // 关闭内核句柄
  closeHandle(handle: unknown): number;
  // 读取最近一次 Win32 错误码
  getLastError(): number;
  // 按 pid 打开进程句柄
  openProcess(access: number, inherit: boolean, pid: number): unknown;
  // 判断原生指针是否为空
  isNullPtr(value: unknown): boolean;
}

// 原生模块的最小结构，避免在类型层依赖其内部类型
interface LocalLlmNativeJobModule {
  // 在共享绑定表上追加自定义函数
  extendWin32ProcessBindings(
    create: (context: {
      kernel32: unknown;
      bind: (
        library: unknown,
        name: string,
        result: string,
        args: string[],
      ) => unknown;
    }) => { openProcess: unknown },
  ): Record<string, unknown>;
  // 判断原生指针是否为空
  isNullPtr(value: unknown): boolean;
}

// 判断进程是否存活；无权限探测时视为存活
export function isLocalLlmProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

// 使用系统 taskkill 强制结束指定进程及其子进程
async function runTaskkill(pid: number): Promise<void> {
  await new Promise<void>((resolve) => {
    const killer = nodeSpawn(TASKKILL_COMMAND, ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    killer.once('error', () => resolve());
    killer.once('exit', () => resolve());
  });
}

// 加载共享 Win32 绑定，并追加 OpenProcess 绑定
async function loadWin32JobBindings(): Promise<LocalLlmWin32JobBindings> {
  if (nativeJobBindings === null) {
    nativeJobBindings = Promise.resolve()
      .then(() => {
        const nativeRequire = createRequire(__filename);
        const native = nativeRequire('@deepseek-ai/dsh-win32-process') as LocalLlmNativeJobModule;
        const extended = native.extendWin32ProcessBindings((context) => ({
          openProcess: context.bind(context.kernel32, 'OpenProcess', 'void *', [
            'uint32',
            'int',
            'uint32',
          ]),
        }));
        const bindings = extended as unknown as LocalLlmWin32JobBindings;
        return { ...bindings, isNullPtr: native.isNullPtr } as LocalLlmWin32JobBindings;
      })
      .catch((error: unknown) => {
        nativeJobBindings = null;
        throw error;
      });
  }
  return nativeJobBindings;
}

// Win32 作业对象端口的真实实现
class LocalLlmWin32JobPort implements LocalLlmJobPort {
  // 原生绑定集合
  private readonly api: LocalLlmWin32JobBindings;
  // 作业对象句柄
  private jobHandle: unknown;
  // 句柄是否已经关闭
  private closed = false;

  // 保存绑定与句柄
  constructor(api: LocalLlmWin32JobBindings, jobHandle: unknown) {
    this.api = api;
    this.jobHandle = jobHandle;
  }

  // 创建带 kill-on-close 限制的匿名作业对象
  static async create(): Promise<LocalLlmWin32JobPort> {
    const api = await loadWin32JobBindings();
    const jobHandle = api.createJobObjectW(null, null);
    if (api.isNullPtr(jobHandle)) {
      throw new Error('CreateJobObjectW failed');
    }
    try {
      const information = Buffer.alloc(JOB_OBJECT_EXTENDED_LIMIT_SIZE);
      information.writeUInt32LE(
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOB_OBJECT_EXTENDED_LIMIT_FLAGS_OFFSET,
      );
      const applied = api.setInformationJobObject(
        jobHandle,
        JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
        information,
        information.length,
      );
      if (applied === 0) {
        throw new Error(`SetInformationJobObject failed (Win32 ${api.getLastError()})`);
      }
    } catch (error) {
      api.closeHandle(jobHandle);
      throw error;
    }
    return new LocalLlmWin32JobPort(api, jobHandle);
  }

  // 打开子进程句柄并加入作业，随后立即关闭临时进程句柄
  assign(pid: number): void {
    this.ensureOpen();
    const processHandle = this.api.openProcess(PROCESS_ASSIGN_ACCESS, false, pid);
    if (this.api.isNullPtr(processHandle)) {
      throw new Error(`OpenProcess failed (Win32 ${this.api.getLastError()})`);
    }
    try {
      if (this.api.assignProcessToJobObject(this.jobHandle, processHandle) === 0) {
        throw new Error(`AssignProcessToJobObject failed (Win32 ${this.api.getLastError()})`);
      }
    } finally {
      this.api.closeHandle(processHandle);
    }
  }

  // 终止作业内的全部进程
  terminate(): void {
    this.ensureOpen();
    if (this.api.terminateJobObject(this.jobHandle, 1) === 0) {
      throw new Error(`TerminateJobObject failed (Win32 ${this.api.getLastError()})`);
    }
  }

  // 读取作业内仍在运行的进程数量
  activeProcessCount(): number {
    this.ensureOpen();
    const information = Buffer.alloc(JOB_OBJECT_BASIC_ACCOUNTING_SIZE);
    const queried = this.api.queryInformationJobObject(
      this.jobHandle,
      JOB_OBJECT_BASIC_ACCOUNTING_INFORMATION_CLASS,
      information,
      information.length,
      null,
    );
    if (queried === 0) {
      throw new Error(`QueryInformationJobObject failed (Win32 ${this.api.getLastError()})`);
    }
    return information.readUInt32LE(JOB_OBJECT_BASIC_ACCOUNTING_ACTIVE_OFFSET);
  }

  // 关闭作业句柄；重复调用直接忽略
  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.api.closeHandle(this.jobHandle);
  }

  // 已关闭的端口拒绝继续操作
  private ensureOpen(): void {
    if (this.closed) {
      throw new Error('job object already closed');
    }
  }
}

// 等待子进程完成 spawn 并获得 pid
function awaitSpawn(child: ChildProcess): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    if (child.pid !== undefined) {
      resolve(child.pid);
      return;
    }
    const onSpawn = (): void => {
      if (child.pid !== undefined) {
        resolve(child.pid);
      } else {
        reject(new Error('spawn did not produce a pid'));
      }
    };
    const onError = (error: Error): void => {
      child.off('spawn', onSpawn);
      reject(error);
    };
    child.once('spawn', onSpawn);
    child.once('error', onError);
  });
}

// 进程树管理器：一次实例对应一次子进程启动
export class LocalLlmProcessTree implements LocalLlmProcessTreeHandle {
  // 子进程 pid
  readonly pid: number;
  // 标准输出流
  readonly stdout: Readable | null;
  // 标准错误流
  readonly stderr: Readable | null;
  // 子进程退出 Promise
  readonly exited: Promise<LocalLlmProcessExitInfo>;

  // 底层子进程
  private readonly child: ChildProcess;
  // 目标平台
  private readonly platform: NodeJS.Platform;
  // 作业对象端口，不可用时为 null
  private job: LocalLlmJobPort | null;
  // 进程强行结束函数
  private readonly killPid: (pid: number, signal?: NodeJS.Signals | number) => boolean;
  // 系统 taskkill 调用
  private readonly taskkill: (pid: number) => Promise<void>;
  // 时钟
  private readonly now: () => number;
  // 等待函数
  private readonly sleep: (ms: number) => Promise<void>;
  // 终止等待上限
  private readonly terminateTimeoutMs: number;
  // 轮询间隔
  private readonly pollIntervalMs: number;
  // 退出信息；未退出时为 null
  private exitInfo: LocalLlmProcessExitInfo | null = null;
  // 在途终止 Promise，用于去重
  private terminatePromise: Promise<void> | null = null;
  // 是否已经释放句柄
  private releasedFlag = false;

  // 保存子进程与依赖，并挂接退出监听
  private constructor(input: {
    child: ChildProcess;
    pid: number;
    platform: NodeJS.Platform;
    job: LocalLlmJobPort | null;
    killPid: (pid: number, signal?: NodeJS.Signals | number) => boolean;
    taskkill: (pid: number) => Promise<void>;
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    terminateTimeoutMs: number;
    pollIntervalMs: number;
  }) {
    this.child = input.child;
    this.pid = input.pid;
    this.platform = input.platform;
    this.job = input.job;
    this.killPid = input.killPid;
    this.taskkill = input.taskkill;
    this.now = input.now;
    this.sleep = input.sleep;
    this.terminateTimeoutMs = input.terminateTimeoutMs;
    this.pollIntervalMs = input.pollIntervalMs;
    this.stdout = input.child.stdout;
    this.stderr = input.child.stderr;
    this.exited = new Promise<LocalLlmProcessExitInfo>((resolve) => {
      const complete = (code: number | null, signal: NodeJS.Signals | null): void => {
        if (this.exitInfo !== null) {
          return;
        }
        this.exitInfo = { code, signal };
        resolve(this.exitInfo);
      };
      if (input.child.exitCode !== null || input.child.signalCode !== null) {
        complete(input.child.exitCode, input.child.signalCode);
        return;
      }
      input.child.once('exit', complete);
    });
    // 已成功启动后的错误事件不能变成未处理异常
    input.child.on('error', () => undefined);
  }

  // 启动子进程、创建作业对象并立即把子进程加入作业
  static async start(
    input: LocalLlmProcessTreeStartInput,
    deps: LocalLlmProcessTreeDeps = {},
  ): Promise<LocalLlmProcessTree> {
    const platform = deps.platform ?? process.platform;
    const spawnProcess = deps.spawnProcess ?? defaultSpawn;
    const now = deps.now ?? (() => Date.now());
    const sleep = deps.sleep ?? ((ms: number) => delay(ms));
    const killPid =
      deps.killPid ??
      ((pid: number, signal?: NodeJS.Signals | number) => {
        try {
          process.kill(pid, signal);
          return true;
        } catch {
          return false;
        }
      });
    const taskkill = deps.taskkill ?? runTaskkill;
    const terminateTimeoutMs = deps.terminateTimeoutMs ?? DEFAULT_TERMINATE_TIMEOUT_MS;
    const pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

    // 先创建作业对象，避免子进程先于作业启动
    let job: LocalLlmJobPort | null = null;
    try {
      job = deps.createJob ? await deps.createJob() : platform === 'win32'
        ? await LocalLlmWin32JobPort.create()
        : null;
    } catch {
      job = null;
    }

    // 启动子进程；失败时关闭已经创建的作业句柄
    let child: ChildProcess;
    try {
      child = spawnProcess(input.command, [...input.args], {
        cwd: input.cwd,
        env: input.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: platform !== 'win32',
      });
    } catch (error) {
      job?.close();
      throw error;
    }

    // 等待 spawn 结果并取得 pid
    let pid: number;
    try {
      pid = await awaitSpawn(child);
    } catch (error) {
      job?.close();
      throw error;
    }

    // 尽早把子进程加入作业；失败时退回 taskkill 路径
    if (job !== null) {
      try {
        job.assign(pid);
      } catch {
        job.close();
        job = null;
      }
    }

    return new LocalLlmProcessTree({
      child,
      pid,
      platform,
      job,
      killPid,
      taskkill,
      now,
      sleep,
      terminateTimeoutMs,
      pollIntervalMs,
    });
  }

  // 子进程是否仍存活
  isAlive(): boolean {
    return !this.hasExited() && isLocalLlmProcessAlive(this.pid);
  }

  // 是否已经释放句柄，供测试断言
  get released(): boolean {
    return this.releasedFlag;
  }

  // 终止整棵进程树并确认全部退出后释放句柄
  terminate(): Promise<void> {
    if (this.terminatePromise === null) {
      this.terminatePromise = this.runTerminate();
    }
    return this.terminatePromise;
  }

  // 子进程已自然退出时清理残留后代并释放作业句柄
  async release(): Promise<void> {
    if (this.releasedFlag) {
      return;
    }
    if (!this.hasExited()) {
      await this.terminate();
      return;
    }
    try {
      if (this.job !== null) {
        try {
          if (this.job.activeProcessCount() > 0) {
            this.job.terminate();
          }
        } catch {
          // 作业已不可查询时直接关闭句柄，由 kill-on-close 兜底
        }
        const deadline = this.now() + this.terminateTimeoutMs;
        while (this.job !== null && !this.isJobEmpty() && this.now() < deadline) {
          await this.sleep(this.pollIntervalMs);
        }
      }
    } finally {
      this.closeJob();
    }
  }

  // 执行终止流程：先终止作业，超时后补强制结束，最后统一关闭句柄
  private async runTerminate(): Promise<void> {
    try {
      if (this.job !== null) {
        try {
          this.job.terminate();
        } catch {
          await this.killFallback();
        }
      } else {
        await this.killFallback();
      }
      let deadline = this.now() + this.terminateTimeoutMs;
      let forcedRound = 0;
      for (;;) {
        if (this.hasExited() && this.isJobEmpty()) {
          return;
        }
        if (this.now() >= deadline) {
          if (forcedRound >= 1) {
            throw new Error('process tree termination timed out');
          }
          forcedRound += 1;
          await this.killFallback();
          deadline = this.now() + this.terminateTimeoutMs;
          continue;
        }
        await this.sleep(this.pollIntervalMs);
      }
    } finally {
      this.closeJob();
    }
  }

  // 作业不可用或终止超时时的回退：Windows 用 taskkill /T /F，其他平台终止进程组
  private async killFallback(): Promise<void> {
    if (this.platform === 'win32') {
      await this.taskkill(this.pid);
      try {
        this.child.kill('SIGKILL');
      } catch {
        // 子进程可能已经退出
      }
      return;
    }
    try {
      this.killPid(-this.pid, 'SIGKILL');
    } catch {
      // 进程组可能已不存在
    }
    try {
      this.child.kill('SIGKILL');
    } catch {
      // 子进程可能已经退出
    }
  }

  // 子进程是否已经退出
  private hasExited(): boolean {
    return this.exitInfo !== null;
  }

  // 作业内是否已经没有任何进程
  private isJobEmpty(): boolean {
    if (this.job === null) {
      return true;
    }
    try {
      return this.job.activeProcessCount() === 0;
    } catch {
      return false;
    }
  }

  // 关闭作业句柄并标记资源已释放
  private closeJob(): void {
    const job = this.job;
    this.job = null;
    if (job !== null) {
      try {
        job.close();
      } catch {
        // 句柄关闭失败时不再重复释放
      }
    }
    this.releasedFlag = true;
  }
}

// 终止不属于当前进程树的遗留进程（启动锁接管失败后的清理，以及被接管引擎的停止）
export async function terminateLocalLlmProcessTree(
  input: LocalLlmTerminatePidInput,
): Promise<boolean> {
  const platform = input.platform ?? process.platform;
  const timeoutMs = input.timeoutMs ?? DEFAULT_TERMINATE_TIMEOUT_MS;
  const pollIntervalMs = input.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? ((ms: number) => delay(ms));
  const isAlive = input.isProcessAlive ?? isLocalLlmProcessAlive;
  const killPid =
    input.killPid ??
    ((pid: number, signal?: NodeJS.Signals | number) => {
      try {
        process.kill(pid, signal);
        return true;
      } catch {
        return false;
      }
    });
  const taskkill = input.taskkill ?? runTaskkill;

  if (!isAlive(input.pid)) {
    return true;
  }
  if (platform === 'win32') {
    await taskkill(input.pid);
  } else {
    try {
      killPid(-input.pid, 'SIGKILL');
    } catch {
      // 进程组可能已不存在
    }
    killPid(input.pid, 'SIGKILL');
  }
  const deadline = now() + timeoutMs;
  while (isAlive(input.pid) && now() < deadline) {
    await sleep(pollIntervalMs);
  }
  return !isAlive(input.pid);
}
