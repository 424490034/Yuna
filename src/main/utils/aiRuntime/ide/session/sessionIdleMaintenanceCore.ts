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

  /** 执行任务（异常收敛到 onError） */
  const run = async (): Promise<void> => {
    const controller = new AbortController();
    running = controller;
    try {
      await options.runTask({ signal: controller.signal });
    } catch (error) {
      if (!controller.signal.aborted) {
        reportError(error);
      }
    } finally {
      if (running === controller) {
        running = undefined;
      }
    }
  };

  /** 计时到点：忙碌则跳过并重新排程 */
  const onDue = (): void => {
    timer = undefined;
    if (disposed || !config.enabled || running) {
      return;
    }
    if (isBusy()) {
      arm();
      return;
    }
    void run();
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
      clearTimer();
      abortRunning();
      if (shouldRearm) {
        arm();
      }
    },
    cancel(): void {
      clearTimer();
      abortRunning();
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      clearTimer();
      abortRunning();
    },
    get isRunning(): boolean {
      return running !== undefined;
    },
    get isArmed(): boolean {
      return timer !== undefined;
    },
  };
}
