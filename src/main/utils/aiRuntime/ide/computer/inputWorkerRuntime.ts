// info 输入 worker 生命周期：拉起/复用/停止/强制终止进程，处理崩溃与重启上限
// info 与安全门、Escape 状态解耦，便于单测覆盖进程管理

import { DesktopError } from './errors';
import { InputWorkerChannel } from './inputWorkerChannel';
import { workerError } from './inputSupervisorSupport';
import {
  DEFAULT_MAX_RESTARTS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_STOP_TIMEOUT_MS,
  type InputSupervisorOptions,
  type InputWorkerProcess,
  type InputWorkerState,
} from './inputSupervisorTypes';

/** 已启动 worker 会话（进程 + 传输通道） */
export interface WorkerSession {
  process: InputWorkerProcess;
  channel: InputWorkerChannel;
}

/** 输入 worker 运行时 */
export class InputWorkerRuntime {
  /** 进程工厂 */
  readonly #spawn: InputSupervisorOptions['spawn'];

  /** 进程树终止 */
  readonly #killTree: (pid: number | undefined) => Promise<void>;

  /** 动作超时 */
  readonly requestTimeoutMs: number;

  /** 停止等待 */
  readonly #stopTimeoutMs: number;

  /** 最大重启次数 */
  readonly #maxRestarts: number;

  /** 当前会话 */
  #session: WorkerSession | null = null;

  /** 当前状态 */
  #state: InputWorkerState = 'idle';

  /** 已重启次数 */
  #restarts = 0;

  /** 是否已永久关闭 */
  #closed = false;

  /** 退出等待器 */
  #exitWaiters: Array<() => void> = [];

  /** 取消代数（停止/取消后使在途请求失效） */
  #generation = 0;

  constructor(options: InputSupervisorOptions) {
    this.#spawn = options.spawn;
    this.#killTree = options.killTree ?? (async () => undefined);
    this.requestTimeoutMs =
      options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.#stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
    this.#maxRestarts = options.maxRestarts ?? DEFAULT_MAX_RESTARTS;
  }

  /** 当前状态 */
  state(): InputWorkerState {
    return this.#state;
  }

  /** 已重启次数 */
  restarts(): number {
    return this.#restarts;
  }

  /** 当前代数 */
  generation(): number {
    return this.#generation;
  }

  /** 当前会话 */
  session(): WorkerSession | null {
    return this.#session;
  }

  /** 进程 pid */
  pid(): number | undefined {
    return this.#session?.process.pid;
  }

  /** 递增代数（使在途请求失效） */
  invalidate(): void {
    this.#generation += 1;
  }

  /** 启动 worker（已在运行则复用） */
  async start(): Promise<void> {
    if (this.#closed) {
      throw new DesktopError(
        'WORKER_EXITED',
        '桌面输入会话已关闭',
        '请重新发起桌面控制；已关闭的会话不会自动复活。',
      );
    }
    if (this.#state === 'ready') {
      return;
    }
    if (this.#state === 'crashed') {
      if (this.#restarts >= this.#maxRestarts) {
        throw new DesktopError(
          'WORKER_EXITED',
          '桌面输入 worker 连续崩溃，已达重启上限',
          '请检查 PowerShell 是否可用后重试；不会留下后台进程。',
        );
      }
      this.#restarts += 1;
    }
    this.#state = 'starting';
    const process = this.#spawn();
    this.#session = {
      process,
      channel: new InputWorkerChannel(process),
    };
    process.onStderr(() => undefined);
    process.onExit((code) => this.#onExit(code));
    this.#state = 'ready';
  }

  /** 拒绝当前全部在途请求 */
  rejectPending(error: Error): void {
    this.#session?.channel.rejectAll(error);
  }

  /** 优雅停止 worker */
  async stop(): Promise<void> {
    const session = this.#session;
    if (!session) {
      this.#state = 'stopped';
      return;
    }
    this.#state = 'stopping';
    const exited = this.#waitExit();
    try {
      session.process.write(
        `${JSON.stringify({ id: 'close', action: { kind: 'close' } })}\n`,
      );
    } catch {
      // info 写入失败说明进程已不可用，直接走终止路径
    }
    session.process.endInput();
    const timedOut = await Promise.race([
      exited.then(() => false),
      new Promise<boolean>((resolve) =>
        setTimeout(() => resolve(true), this.#stopTimeoutMs),
      ),
    ]);
    if (timedOut) {
      session.process.kill();
      await this.#killTree(session.process.pid);
    }
    this.#session = null;
    this.#state = 'stopped';
  }

  /** 强制终止进程并等待退出 */
  async kill(): Promise<void> {
    const session = this.#session;
    if (!session) {
      this.#state = 'stopped';
      return;
    }
    this.#state = 'stopping';
    const exited = this.#waitExit();
    session.process.kill();
    await Promise.race([
      exited,
      new Promise<void>((resolve) =>
        setTimeout(() => resolve(), this.#stopTimeoutMs),
      ),
    ]);
    await this.#killTree(session.process.pid);
    this.#session = null;
    this.#state = 'stopped';
  }

  /** 永久关闭（不自动重启） */
  async close(): Promise<void> {
    this.#closed = true;
    await this.stop();
  }

  /** 处理进程退出 */
  #onExit(code: number | null): void {
    const wasStopping = this.#state === 'stopping' || this.#state === 'stopped';
    const message =
      code === null ? '桌面输入 worker 已退出' : `桌面输入 worker 已退出（${code}）`;
    this.#session?.channel.rejectAll(workerError('WORKER_EXITED', message));
    this.#session = null;
    this.#state = wasStopping ? 'stopped' : 'crashed';
    const waiters = this.#exitWaiters;
    this.#exitWaiters = [];
    for (const waiter of waiters) {
      waiter();
    }
  }

  /** 等待进程退出 */
  #waitExit(): Promise<void> {
    return new Promise((resolve) => {
      this.#exitWaiters.push(resolve);
    });
  }
}
