/**
 * 应用退出闸门状态机：可取消的退出前询问 + 有序排水 + 总超时。
 *
 * 口径：
 * - 首次退出先询问退出前钩子，钩子可否决本次退出；
 * - 询问期间再次退出会中止询问，跳过闸门直接排水；
 * - 排水按声明顺序串行执行，并发多次退出只执行一次；
 * - 总超时触发后立即返回超时结论，调用方负责强制退出并记录原因。
 */

/** 退出闸门阶段 */
export type ShutdownPhase = 'idle' | 'gating' | 'draining' | 'done';

/** 退出结论 */
export type ShutdownOutcome = 'exited' | 'cancelled' | 'timeout';

/** 退出闸门默认总超时（毫秒） */
export const SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS = 120_000;

/** 退出排水阶段 */
export interface ShutdownDrainStage {
  /** 阶段名（用于顺序断言与错误定位） */
  name: string;
  /** 执行排水；signal 在总超时时触发 */
  run: (signal: AbortSignal) => Promise<void> | void;
}

/** 退出前询问入参 */
export interface ShutdownGateAsk {
  /** 询问退出前钩子；返回 false 表示取消本次退出 */
  (signal: AbortSignal): Promise<boolean> | boolean;
}

/** 超时结论 */
export interface ShutdownTimeoutInfo {
  /** 超时原因（可直接写入日志） */
  reason: string;
  /** 从首次退出请求到超时的耗时（毫秒） */
  elapsedMs: number;
}

/** 退出闸门选项 */
export interface ShutdownGateOptions {
  /** 退出前询问；缺省表示无钩子，直接进入排水 */
  ask?: ShutdownGateAsk;
  /** 有序排水阶段 */
  stages?: readonly ShutdownDrainStage[];
  /** 总超时（毫秒，缺省 120000） */
  timeoutMs?: number;
  /** 超时回调（记录原因） */
  onTimeout?: (info: ShutdownTimeoutInfo) => void;
  /** 单阶段异常回调（异常不阻断后续阶段） */
  onStageError?: (stageName: string, error: unknown) => void;
}

/** 退出结论详情 */
export interface ShutdownResult {
  /** 结论 */
  outcome: ShutdownOutcome;
  /** 已完成的排水阶段名 */
  completedStages: string[];
  /** 从首次退出请求到结算的耗时（毫秒） */
  elapsedMs: number;
  /** 超时原因（仅 timeout 结论携带） */
  reason?: string;
}

/** 等待 signal 中止（已中止时立即返回） */
function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const onAbort = (): void => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** 退出闸门状态机 */
export class ShutdownGate {
  /** 固定选项 */
  readonly #options: ShutdownGateOptions;
  /** 当前阶段 */
  #phase: ShutdownPhase = 'idle';
  /** 当前退出流程（并发请求复用同一 Promise） */
  #runPromise: Promise<ShutdownResult> | null = null;
  /** 退出前询问的中止控制器 */
  #askController: AbortController | null = null;
  /** 排水中止控制器 */
  #drainController: AbortController | null = null;
  /** 总超时定时器 */
  #timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  /** 超时 Promise 的结算函数 */
  #timeoutResolve: ((result: ShutdownResult) => void) | null = null;
  /** 是否已超时 */
  #timedOut = false;
  /** 本次生效的总超时（毫秒） */
  #timeoutMs = SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS;
  /** 首次退出请求时间 */
  #startedAt = 0;
  /** 已完成阶段 */
  #completedStages: string[] = [];

  /**
   * 创建退出闸门
   *
   * @param options 闸门选项
   */
  constructor(options: ShutdownGateOptions = {}) {
    this.#options = options;
  }

  /** 当前阶段 */
  get phase(): ShutdownPhase {
    return this.#phase;
  }

  /**
   * 请求退出
   *
   * @param options force=true 时跳过退出前询问
   * @returns 退出结论（并发请求共享同一结论）
   */
  request(options: { force?: boolean } = {}): Promise<ShutdownResult> {
    if (this.#phase === 'draining' || this.#phase === 'done') {
      // 排水已开始：后续退出请求不再重复排水
      return this.#runPromise ?? this.#immediateResult('exited');
    }
    if (this.#phase === 'gating') {
      // 询问期间再次退出：中止询问，跳过闸门继续排水
      this.#askController?.abort();
      return this.#runPromise ?? this.#immediateResult('exited');
    }
    const force = options.force === true;
    this.#phase = force || !this.#options.ask ? 'draining' : 'gating';
    this.#startedAt = Date.now();
    this.#completedStages = [];
    this.#timedOut = false;
    this.#armTimeout();
    this.#runPromise = this.#execute(force);
    return this.#runPromise;
  }

  /** 无进行中流程时的即时结论 */
  #immediateResult(outcome: ShutdownOutcome): Promise<ShutdownResult> {
    return Promise.resolve({
      outcome,
      completedStages: [],
      elapsedMs: 0,
    });
  }

  /** 执行退出流程并与总超时竞速 */
  #execute(force: boolean): Promise<ShutdownResult> {
    const work = this.#run(force);
    const timeout = new Promise<ShutdownResult>((resolve) => {
      this.#timeoutResolve = resolve;
    });
    return Promise.race([work, timeout]);
  }

  /** 安装总超时定时器 */
  #armTimeout(): void {
    const timeoutMs =
      typeof this.#options.timeoutMs === 'number' && this.#options.timeoutMs > 0
        ? this.#options.timeoutMs
        : SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS;
    this.#timeoutMs = timeoutMs;
    this.#timeoutTimer = setTimeout(() => {
      this.#timeoutTimer = null;
      if (this.#phase === 'done') {
        return;
      }
      this.#timedOut = true;
      this.#phase = 'done';
      const reason = `退出排水超时（${timeoutMs}ms），强制退出`;
      const result: ShutdownResult = {
        outcome: 'timeout',
        completedStages: [...this.#completedStages],
        elapsedMs: Date.now() - this.#startedAt,
        reason,
      };
      this.#askController?.abort();
      this.#drainController?.abort();
      try {
        this.#options.onTimeout?.({
          reason,
          elapsedMs: result.elapsedMs,
        });
      } catch {
        // 超时回调异常不影响强制退出
      }
      this.#resolveTimeout(result);
    }, timeoutMs);
    this.#timeoutTimer.unref?.();
  }

  /** 结算超时 Promise（仅一次） */
  #resolveTimeout(result: ShutdownResult): void {
    const resolve = this.#timeoutResolve;
    this.#timeoutResolve = null;
    resolve?.(result);
  }

  /** 清理总超时定时器 */
  #clearTimeoutTimer(): void {
    if (!this.#timeoutTimer) {
      return;
    }
    clearTimeout(this.#timeoutTimer);
    this.#timeoutTimer = null;
  }

  /** 执行退出前询问与有序排水 */
  async #run(force: boolean): Promise<ShutdownResult> {
    if (!force && this.#options.ask) {
      const allowed = await this.#askGate();
      if (this.#timedOut) {
        return this.#timeoutResult();
      }
      if (!allowed) {
        this.#resetIdle();
        return {
          outcome: 'cancelled',
          completedStages: [],
          elapsedMs: Date.now() - this.#startedAt,
        };
      }
    }
    this.#phase = 'draining';
    await this.#drain();
    if (this.#timedOut) {
      return this.#timeoutResult();
    }
    this.#clearTimeoutTimer();
    this.#timeoutResolve = null;
    this.#phase = 'done';
    return {
      outcome: 'exited',
      completedStages: [...this.#completedStages],
      elapsedMs: Date.now() - this.#startedAt,
    };
  }

  /** 询问退出前钩子；中止视为允许退出 */
  async #askGate(): Promise<boolean> {
    const ask = this.#options.ask;
    if (!ask) {
      return true;
    }
    const controller = new AbortController();
    this.#askController = controller;
    try {
      const allowed = await ask(controller.signal);
      // 二次退出或超时会中止询问，此时不再采纳否决
      return controller.signal.aborted ? true : allowed;
    } catch {
      // 钩子异常不阻断退出
      return true;
    } finally {
      if (this.#askController === controller) {
        this.#askController = null;
      }
    }
  }

  /** 按声明顺序执行排水阶段 */
  async #drain(): Promise<void> {
    const stages = this.#options.stages ?? [];
    const controller = new AbortController();
    this.#drainController = controller;
    try {
      for (const stage of stages) {
        if (this.#timedOut || controller.signal.aborted) {
          return;
        }
        try {
          await Promise.race([
            Promise.resolve(stage.run(controller.signal)).then(() => undefined),
            waitForAbort(controller.signal),
          ]);
        } catch (error) {
          if (this.#timedOut) {
            return;
          }
          try {
            this.#options.onStageError?.(stage.name, error);
          } catch {
            // 阶段错误回调异常不影响后续排水
          }
          continue;
        }
        if (!this.#timedOut && !controller.signal.aborted) {
          this.#completedStages.push(stage.name);
        }
      }
    } finally {
      if (this.#drainController === controller) {
        this.#drainController = null;
      }
    }
  }

  /** 构造超时结论 */
  #timeoutResult(): ShutdownResult {
    return {
      outcome: 'timeout',
      completedStages: [...this.#completedStages],
      elapsedMs: Date.now() - this.#startedAt,
      reason: `退出排水超时（${this.#timeoutMs}ms），强制退出`,
    };
  }

  /** 否决后回到空闲，允许后续再次请求退出 */
  #resetIdle(): void {
    this.#clearTimeoutTimer();
    this.#timeoutResolve = null;
    this.#askController = null;
    this.#drainController = null;
    this.#timedOut = false;
    this.#phase = 'idle';
    this.#runPromise = null;
  }
}
