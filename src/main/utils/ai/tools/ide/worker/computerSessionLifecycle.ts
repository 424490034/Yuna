// info 桌面会话生命周期：管理上游监督器实例，提供关闭后按需重建与有限次数崩溃恢复
// info 独立 worker 线程与超时语义由监督器承担，本文件只做实例编排与错误转译
// info 只读快照原样透传，不改动只读分档与审批语义

import type { CapabilityToolSession } from './capabilityToolTypes';
import {
  defaultDesktopSupervisorFactory,
  spawnComputerWorker,
  watchComputerWorker,
  type DesktopSessionSupervisor,
  type DesktopSessionSupervisorFactory,
} from './computerDesktopWorker';
import {
  COMPUTER_SESSION_DEFAULT_MAX_RESTARTS,
  ComputerSessionStateMachine,
} from './computerSessionState';
import {
  ComputerSessionTimeoutError,
  resolveComputerSessionTimeouts,
  withTimeout,
  type ComputerSessionTimeouts,
} from './computerSessionTimeout';

/** 桌面会话选项 */
export interface DesktopSessionOptions {
  /** 超时覆盖（缺省使用统一常量） */
  timeouts?: Partial<ComputerSessionTimeouts>;
  /** 连续异常退出后的自动重建上限 */
  maxRestarts?: number;
  /** 监督器工厂（测试注入） */
  supervisorFactory?: DesktopSessionSupervisorFactory;
}

/** 取用结果（代次用于识别调用期间的异常退出） */
export interface AcquiredDesktopSupervisor {
  /** 当前监督器 */
  supervisor: DesktopSessionSupervisor;
  /** 取用时的监督器代次 */
  generation: number;
}

/** 会话正在重启（重建窗口内并发调用可见） */
export class ComputerSessionRestartingError extends Error {
  constructor() {
    super('桌面会话正在重启，请稍后重试');
    this.name = 'ComputerSessionRestartingError';
  }
}

/** 会话不可用（重建失败或重启预算耗尽） */
export class ComputerSessionUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ComputerSessionUnavailableError';
  }
}

/** 桌面会话生命周期（监督器实例 + 状态机 + 单飞重建/关闭） */
export class ComputerSessionLifecycle {
  /** 能力会话 */
  readonly #session: CapabilityToolSession;

  /** 超时预算 */
  readonly #timeouts: ComputerSessionTimeouts;

  /** 监督器工厂 */
  readonly #factory: DesktopSessionSupervisorFactory;

  /** 生命周期状态机 */
  readonly #machine: ComputerSessionStateMachine;

  /** 当前监督器（重建窗口内为空） */
  #supervisor: DesktopSessionSupervisor | null;

  /** 监督器代次（用于丢弃过期 worker 事件） */
  #generation = 1;

  /** 已登记异常退出的代次（同一代次只计数一次） */
  #crashedGeneration: number | null = null;

  /** 单飞重建任务 */
  #rebuildPromise: Promise<void> | null = null;

  /** 单飞关闭任务 */
  #closePromise: Promise<void> | null = null;

  constructor(session: CapabilityToolSession, options: DesktopSessionOptions = {}) {
    this.#session = session;
    this.#timeouts = resolveComputerSessionTimeouts(options.timeouts);
    this.#factory = options.supervisorFactory ?? defaultDesktopSupervisorFactory;
    this.#machine = new ComputerSessionStateMachine(
      options.maxRestarts ?? COMPUTER_SESSION_DEFAULT_MAX_RESTARTS,
    );
    // info 首次创建保持原有行为：构造即持有监督器，首次调用直接可用
    this.#supervisor = this.#createSupervisor();
    this.#machine.markReady();
  }

  /** 是否处于关闭待重建态 */
  isClosed(): boolean {
    return this.#machine.isClosed();
  }

  /** 取用可用监督器（关闭或异常后按需重建） */
  async acquire(): Promise<AcquiredDesktopSupervisor> {
    const decision = this.#machine.beginAcquire();
    if (decision.type === 'use' && this.#supervisor) {
      return { supervisor: this.#supervisor, generation: this.#generation };
    }
    if (decision.type === 'restarting') {
      throw new ComputerSessionRestartingError();
    }
    if (decision.type === 'failed') {
      throw new ComputerSessionUnavailableError(
        `桌面会话已连续异常退出 ${decision.crashes} 次，超过自动重启上限 ${decision.maxRestarts} 次`,
      );
    }
    try {
      await this.#rebuild();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ComputerSessionUnavailableError(`桌面会话重建失败：${reason}`);
    }
    const supervisor = this.#supervisor;
    if (!supervisor) {
      throw new ComputerSessionUnavailableError('桌面会话重建失败，请稍后重试');
    }
    return { supervisor, generation: this.#generation };
  }

  /** 关闭桌面会话（幂等；关闭超时不阻塞退出） */
  async close(): Promise<void> {
    if (this.#closePromise) {
      return this.#closePromise;
    }
    const supervisor = this.#supervisor;
    this.#supervisor = null;
    this.#crashedGeneration = null;
    this.#machine.markClosed();
    if (!supervisor) {
      return;
    }
    this.#closePromise = this.#closeSupervisor(supervisor)
      .catch((error: unknown) => {
        // info 关闭超时按完成处理，其余关闭失败上抛供上层记录诊断
        if (!(error instanceof ComputerSessionTimeoutError)) {
          throw error;
        }
      })
      .finally(() => {
        this.#closePromise = null;
      });
    return this.#closePromise;
  }

  /** 调用错误转译：异常退出时补上正在重建的可读上下文 */
  toInvocationError(error: unknown, generation: number): Error {
    const normalized = error instanceof Error ? error : new Error(String(error));
    if (this.#crashedGeneration === generation) {
      return new Error(`桌面会话异常退出，正在自动重建，请稍后重试：${normalized.message}`);
    }
    return normalized;
  }

  /** 单飞重建监督器（失败保留可重试） */
  #rebuild(): Promise<void> {
    if (this.#rebuildPromise) {
      return this.#rebuildPromise;
    }
    const previous = this.#supervisor;
    this.#supervisor = null;
    const task = async (): Promise<void> => {
      // info 让出微任务：重建窗口内并发调用可观察到「正在重启」状态
      await Promise.resolve();
      if (previous) {
        try {
          await this.#closeSupervisor(previous);
        } catch {
          // info 旧实例关闭失败不阻断重建：其 worker 已异常退出
        }
      }
      if (this.#machine.isClosed()) {
        return;
      }
      this.#generation += 1;
      const created = this.#createSupervisor();
      if (this.#machine.isClosed()) {
        // info 重建期间发生了关闭：关闭刚创建的监督器，避免遗留资源
        try {
          await this.#closeSupervisor(created);
        } catch {
          // info 关闭竞态下的失败不再上抛，避免覆盖关闭结果
        }
        return;
      }
      this.#supervisor = created;
      this.#machine.markReady();
    };
    this.#rebuildPromise = task()
      .catch((error: unknown) => {
        this.#machine.markRebuildFailed();
        throw error instanceof Error ? error : new Error(String(error));
      })
      .finally(() => {
        this.#rebuildPromise = null;
      });
    return this.#rebuildPromise;
  }

  /** 创建监督器并挂接 worker 异常监听 */
  #createSupervisor(): DesktopSessionSupervisor {
    const generation = this.#generation;
    const createWorker = () =>
      watchComputerWorker(spawnComputerWorker(), () => {
        this.#handleWorkerFailure(generation);
      });
    return this.#factory(this.#session, createWorker, {
      startMs: this.#timeouts.startMs,
      closeMs: this.#timeouts.closeMs,
    });
  }

  /** 登记 worker 异常退出并触发单飞重建 */
  #handleWorkerFailure(generation: number): void {
    if (generation !== this.#generation) {
      return;
    }
    if (this.#crashedGeneration === generation) {
      return;
    }
    if (this.#machine.isClosed()) {
      return;
    }
    this.#crashedGeneration = generation;
    const decision = this.#machine.noteCrash();
    if (decision.type !== 'rebuild') {
      return;
    }
    void this.#rebuild().catch(() => undefined);
  }

  /** 关闭单个监督器（有界超时；超时与失败由调用方决定是否上抛） */
  async #closeSupervisor(supervisor: DesktopSessionSupervisor): Promise<void> {
    await withTimeout(
      Promise.resolve(supervisor.close()),
      this.#timeouts.closeMs,
      '关闭桌面会话超时',
    );
  }
}
