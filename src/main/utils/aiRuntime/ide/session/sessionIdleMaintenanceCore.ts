// info 会话空闲维护调度核心：阈值可配置、任务可取消、失败不影响主流程
// info 空闲维护只运行内存级轻量任务，不与压缩/落盘共用同一写锁

/** 默认空闲阈值（毫秒） */
export const DEFAULT_IDLE_MAINTENANCE_MS = 5 * 60_000;

/** 空闲阈值下限（毫秒） */
export const MIN_IDLE_MAINTENANCE_MS = 5_000;

/** 空闲阈值上限（毫秒，24 小时） */
export const MAX_IDLE_MAINTENANCE_MS = 24 * 60 * 60_000;

/** 会话空闲维护配置 */
export interface IdleMaintenanceConfig {
  /** 是否启用空闲维护 */
  enabled: boolean;
  /** 静默多久后触发（毫秒） */
  idleMs: number;
}

/** 空闲任务上下文（signal 在会话出现新活动时中止） */
export interface IdleMaintenanceTaskContext {
  /** 中止信号 */
  signal: AbortSignal;
  /** 本轮维护代际（排程时确定；新活动/取消/切换/销毁后旧代际立即作废） */
  epoch: number;
  /** 代际是否仍为当前（含信号未中止）：异步步骤前后各校验一次，防早到结果落到新状态 */
  isCurrent: () => boolean;
}

/** 串行任务队列：同一队列内的任务按入队顺序逐个执行，前一个完成后才启动下一个 */
export interface SerialTaskQueue {
  /** 入队一个任务，返回该任务自身的完成结果（失败也会释放队列） */
  run<T>(task: () => T | Promise<T>): Promise<T>;
}

/**
 * 创建串行任务队列
 *
 * 并发入队不并行执行：后一任务总是挂在前一任务（无论成败）之后，
 * 保证「切换/取消/排程」这类状态迁移按调用顺序生效。
 */
export function createSerialTaskQueue(): SerialTaskQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run<T>(task: () => T | Promise<T>): Promise<T> {
      const started = tail.then(task, task);
      // info 队列自身吞掉失败：单个任务异常不得阻塞后续迁移
      tail = started.then(
        () => undefined,
        () => undefined,
      );
      return started;
    },
  };
}

/** 空闲维护任务 */
export type IdleMaintenanceTask = (
  context: IdleMaintenanceTaskContext,
) => void | Promise<void>;

/** 调度器选项 */
export interface IdleMaintenanceSchedulerOptions {
  /** 配置（阈值与开关） */
  config: IdleMaintenanceConfig;
  /** 到点执行的任务 */
  runTask: IdleMaintenanceTask;
  /** 主流程忙碌判定（压缩/落盘/轮次运行中）；为真时跳过并重新排程 */
  isBusy?: () => boolean;
  /** 任务失败回调（默认静默；回调自身抛错也会被吞掉） */
  onError?: (error: unknown) => void;
}

/** 会话空闲维护调度器 */
export interface IdleMaintenanceScheduler {
  /** 会话出现新活动：清除待执行计时并中止在途任务 */
  markActivity(): void;
  /** 会话进入静默：按阈值重新排程 */
  markSettled(): void;
  /** 配置变更：仅对已排程/在途维护生效 */
  refresh(config: IdleMaintenanceConfig): void;
  /** 取消当前计时与在途任务（保留调度器可复用） */
  cancel(): void;
  /** 销毁调度器 */
  dispose(): void;
  /** 是否有任务在途 */
  readonly isRunning: boolean;
  /** 是否有待执行计时 */
  readonly isArmed: boolean;
  /** 当前代际（观测/测试；每次作废类操作递增） */
  readonly epoch: number;
}

/** 数值转有限数（非法回落缺省值） */
function toFinite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 阈值钳制在闭区间内 */
function clampIdleMs(value: number): number {
  return Math.max(MIN_IDLE_MAINTENANCE_MS, Math.min(MAX_IDLE_MAINTENANCE_MS, value));
}

/**
 * 归一化空闲维护配置
 * 支持 `{ enabled, idleMs }` 对象或裸阈值数字；阈值越界自动钳制。
 */
export function resolveIdleMaintenanceConfig(raw: unknown): IdleMaintenanceConfig {
  if (typeof raw === 'number') {
    return { enabled: true, idleMs: clampIdleMs(toFinite(raw, DEFAULT_IDLE_MAINTENANCE_MS)) };
  }
  const record = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  return {
    enabled: record.enabled !== false,
    idleMs: clampIdleMs(toFinite(record.idleMs, DEFAULT_IDLE_MAINTENANCE_MS)),
  };
}

/** 创建会话空闲维护调度器 */
export function createIdleMaintenanceScheduler(
  options: IdleMaintenanceSchedulerOptions,
): IdleMaintenanceScheduler {
  let config = options.config;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: AbortController | undefined;
  let disposed = false;
  // info 维护代际：任何作废类操作（新活动/取消/刷新/销毁）递增，旧任务据此失效
  let epoch = 0;

  /** 换代：让已排程与在途任务的判定立即失效 */
  const bumpEpoch = (): void => {
    epoch += 1;
  };

  /** 清除待执行计时 */
  const clearTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  /** 中止在途任务并立即释放运行位（允许新活动后重新排程） */
  const abortRunning = (): void => {
    if (!running) {
      return;
    }
    running.abort();
    running = undefined;
  };

  /** 上报任务失败（回调异常同样吞掉，绝不向主流程抛出） */
  const reportError = (error: unknown): void => {
    try {
      options.onError?.(error);
    } catch {
      // info 失败回调自身异常：保持空闲维护与主流程隔离
    }
  };

  /** 判定当前是否应跳过本轮维护 */
  const isBusy = (): boolean => {
    try {
      return options.isBusy?.() === true;
    } catch {
      // info 忙碌判定异常按忙碌处理：宁可跳过也不与主流程竞争
      return true;
    }
  };

  /** 执行任务（异常收敛到 onError；代际失效后不计成功也不上报失败） */
  const run = async (runEpoch: number): Promise<void> => {
    const controller = new AbortController();
    running = controller;
    // info 代际判定：本任务启动时的代际必须仍是当前值，且信号未被中止
    const isCurrent = (): boolean => !disposed && epoch === runEpoch && !controller.signal.aborted;
    try {
      await options.runTask({ signal: controller.signal, epoch: runEpoch, isCurrent });
    } catch (error) {
      // info 已换代/已中止的失败属于预期收敛，不上报
      if (isCurrent()) {
        reportError(error);
      }
    } finally {
      if (running === controller) {
        running = undefined;
      }
    }
  };

  /** 计时到点：忙碌则跳过并重新排程；代际已变则不执行 */
  const onDue = (): void => {
    timer = undefined;
    if (disposed || !config.enabled || running) {
      return;
    }
    if (isBusy()) {
      arm();
      return;
    }
    void run(epoch);
  };

  /** 按当前阈值排程 */
  const arm = (): void => {
    clearTimer();
    if (disposed || !config.enabled) {
      return;
    }
    const delay = Math.max(1, config.idleMs);
    timer = setTimeout(onDue, delay);
    timer.unref?.();
  };

  return {
    markActivity(): void {
      if (disposed) {
        return;
      }
      // info 新活动先换代：在途任务即便忽略中止信号，其迟到结果也不得落到后续状态
      bumpEpoch();
      clearTimer();
      abortRunning();
    },
    markSettled(): void {
      if (disposed) {
        return;
      }
      arm();
    },
    refresh(next: IdleMaintenanceConfig): void {
      config = next;
      if (disposed) {
        return;
      }
      const shouldRearm = timer !== undefined || running !== undefined;
      bumpEpoch();
      clearTimer();
      abortRunning();
      if (shouldRearm) {
        arm();
      }
    },
    cancel(): void {
      bumpEpoch();
      clearTimer();
      abortRunning();
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      bumpEpoch();
      clearTimer();
      abortRunning();
    },
    get isRunning(): boolean {
      return running !== undefined;
    },
    get isArmed(): boolean {
      return timer !== undefined;
    },
    get epoch(): number {
      return epoch;
    },
  };
}
