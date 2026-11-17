// info 输入 worker 监督器：安全门之外的 Escape 状态、指针位置与动作执行编排
// info Escape 停止后拒绝后续输入直到用户确认；停止/取消/强制终止委托生命周期运行时

import { DesktopError } from './errors';
import type { PointerPoint } from './humanized';
import type { DesktopInputAction } from './inputActions';
import { toWireAction, type WireInputAction } from './inputWire';
import type { WorkerResponse } from './inputWorkerChannel';
import { InputWorkerRuntime } from './inputWorkerRuntime';
import { isWireAction, workerError } from './inputSupervisorSupport';
import type {
  InputSupervisorOptions,
  InputSupervisorStatus,
  InputWorkerState,
} from './inputSupervisorTypes';

export type {
  InputSupervisorOptions,
  InputSupervisorStatus,
  InputWorkerProcess,
  InputWorkerSpawn,
  InputWorkerState,
} from './inputSupervisorTypes';

/** 输入 worker 监督器 */
export class DesktopInputSupervisor {
  /** 生命周期运行时 */
  readonly #runtime: InputWorkerRuntime;

  /** 是否因 Escape 停止 */
  #escapeStopped = false;

  /** 最近已知指针位置 */
  #pointer: PointerPoint | undefined;

  constructor(options: InputSupervisorOptions) {
    this.#runtime = new InputWorkerRuntime(options);
  }

  /** 读取状态快照 */
  status(): InputSupervisorStatus {
    return {
      state: this.#state(),
      escapeStopped: this.#escapeStopped,
      restarts: this.#runtime.restarts(),
      pid: this.#runtime.pid(),
    };
  }

  /** 最近已知指针位置 */
  pointer(): PointerPoint | undefined {
    return this.#pointer;
  }

  /** 启动 worker（已在运行则复用） */
  async start(): Promise<void> {
    await this.#runtime.start();
  }

  /** 执行输入动作（接受归一动作或已展开的 wire 动作），返回 worker 结果 */
  run(action: DesktopInputAction | WireInputAction): Promise<WorkerResponse['result']> {
    return this.execute(isWireAction(action) ? action : toWireAction(action));
  }

  /** 执行一个输入动作（wire 形状），返回 worker 结果 */
  async execute(action: WireInputAction): Promise<WorkerResponse['result']> {
    if (this.#escapeStopped) {
      throw workerError('ESCAPE_STOPPED', '用户已用 Escape 停止桌面输入');
    }
    const generation = this.#runtime.generation();
    await this.#runtime.start();
    // info 启动期间被停止或取消：拒绝在途请求，避免取消后又注入
    if (generation !== this.#runtime.generation()) {
      throw workerError('CANCELLED', '桌面输入已取消');
    }
    const session = this.#runtime.session();
    if (!session) {
      throw workerError('WORKER_EXITED', '桌面输入 worker 未启动');
    }
    let response: WorkerResponse;
    try {
      response = await session.channel.request(
        action,
        this.#runtime.requestTimeoutMs,
      );
    } catch (error) {
      // info 取消/退出等已有明确错误码时原样上抛，不覆盖为泛化失败
      if (error instanceof DesktopError) {
        throw error;
      }
      throw workerError(
        'INPUT_FAILED',
        error instanceof Error ? error.message : '桌面输入动作失败',
      );
    }
    if (response.ok !== true) {
      const error = workerError(response.code, response.reason);
      if (error.code === 'ESCAPE_STOPPED') {
        this.#escapeStopped = true;
      }
      throw error;
    }
    if (response.result?.x !== undefined && response.result.y !== undefined) {
      this.#pointer = { x: response.result.x, y: response.result.y };
    }
    return response.result;
  }

  /** 用户确认恢复（清除 Escape 停止态并通知 worker） */
  async resumeAfterEscape(): Promise<void> {
    this.#escapeStopped = false;
    const session = this.#runtime.session();
    if (session && this.#state() === 'ready') {
      await session.channel
        .request({ kind: 'resume' }, this.#runtime.requestTimeoutMs)
        .catch(() => undefined);
    }
  }

  /** 取消当前动作并强制终止 worker（可能已产生部分输入） */
  async cancel(): Promise<void> {
    this.#runtime.invalidate();
    this.#runtime.rejectPending(workerError('CANCELLED', '桌面输入已取消'));
    await this.#runtime.kill();
  }

  /** 强制终止 worker 进程树 */
  async forceKill(): Promise<void> {
    this.#runtime.invalidate();
    this.#runtime.rejectPending(
      workerError('CANCELLED', '桌面输入已被强制终止'),
    );
    await this.#runtime.kill();
  }

  /** 优雅停止 worker */
  async stop(): Promise<void> {
    this.#runtime.rejectPending(workerError('CANCELLED', '桌面输入会话已停止'));
    await this.#runtime.stop();
  }

  /** 永久关闭监督器（不自动重启） */
  async close(): Promise<void> {
    this.#escapeStopped = false;
    await this.#runtime.close();
  }

  /** 读取状态：Escape 停止态映射为独立状态 */
  #state(): InputWorkerState {
    return this.#escapeStopped ? 'escape-stopped' : this.#runtime.state();
  }
}

/** 判断错误是否为桌面错误（供上层分支） */
export function isInputDesktopError(value: unknown): value is DesktopError {
  return value instanceof DesktopError;
}
