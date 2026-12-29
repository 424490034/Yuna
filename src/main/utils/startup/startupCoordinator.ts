/**
 * 启动阶段编排核心：把后端就绪拆成「关键任务」与「延后任务」两段。
 *
 * 关键任务完成即放行渲染层（窗口先显示、首轮功能可用），
 * 后台恢复/扫描等延后任务在窗口可见后按声明顺序串行执行，失败可重试且不阻断就绪。
 * 本模块不依赖 Electron，便于单测覆盖启动顺序、重试、取消与竞态。
 */

/** 启动任务阶段：关键任务决定就绪时机，延后任务只做后台补偿 */
export type StartupTaskPhase = 'critical' | 'deferred';

/** 启动任务状态：用于日志与状态观测 */
export type StartupTaskStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'skipped';

/** 单任务重试策略 */
export interface StartupRetryPolicy {
  /** 总尝试次数（含首次），默认 1 */
  maxAttempts?: number;
  /** 重试间隔毫秒，默认 0 */
  delayMs?: number;
}

/** 任务执行上下文：取消信号供耗时任务主动中止 */
export interface StartupTaskContext {
  /** 取消信号 */
  signal: AbortSignal;
  /** 是否已取消 */
  isCancelled: () => boolean;
}

/** 单个启动任务 */
export interface StartupTask {
  /** 任务名（日志与测试断言使用） */
  name: string;
  /** 任务所属阶段 */
  phase: StartupTaskPhase;
  /** 任务执行体，可同步或异步 */
  run: (context: StartupTaskContext) => void | Promise<void>;
  /** 失败重试策略（默认只执行一次） */
  retry?: StartupRetryPolicy;
}

/** 任务状态快照（对外只读副本） */
export interface StartupTaskState {
  /** 任务名 */
  name: string;
  /** 任务所属阶段 */
  phase: StartupTaskPhase;
  /** 当前状态 */
  status: StartupTaskStatus;
  /** 已尝试次数 */
  attempts: number;
  /** 最近一次失败原因 */
  error?: unknown;
}

/** 启动放行模式：deferred 关键任务后放行；strict 全部任务完成才放行（回退旧行为） */
export type StartupDeferralMode = 'deferred' | 'strict';

/** 环境变量来源（便于测试注入） */
export type StartupEnv = Record<string, string | undefined>;

/** 判断布尔开关是否开启（兼容 1/true/on） */
const isEnabledFlag = (raw: string | undefined): boolean => {
  const normalized = (raw ?? '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'on';
};

/** 判断布尔开关是否关闭（兼容 0/false/off） */
const isDisabledFlag = (raw: string | undefined): boolean => {
  const normalized = (raw ?? '').trim().toLowerCase();
  return normalized === '0' || normalized === 'false' || normalized === 'off';
};

/**
 * 解析启动放行模式。
 * 默认 deferred；设置 YUNA_STARTUP_STRICT=1 或 YUNA_STARTUP_DEFER=0 可回退到旧的全量等待行为。
 */
export function resolveStartupDeferralMode(env: StartupEnv): StartupDeferralMode {
  if (isEnabledFlag(env.YUNA_STARTUP_STRICT)) {
    return 'strict';
  }
  if (isDisabledFlag(env.YUNA_STARTUP_DEFER)) {
    return 'strict';
  }
  return 'deferred';
}

/** 启动协调器选项 */
export interface StartupCoordinatorOptions {
  /** 全部启动任务（声明顺序即执行顺序） */
  tasks: StartupTask[];
  /** 放行模式 */
  mode: StartupDeferralMode;
  /** 关键阶段完成（strict 模式下为全部任务完成）时调用一次 */
  onReady: () => void | Promise<void>;
  /** 延后任务失败回调（重试耗尽后触发一次），默认忽略 */
  onTaskError?: (task: StartupTask, error: unknown) => void;
  /** 任务状态变化回调，便于日志与状态观测 */
  onTaskStatusChange?: (state: StartupTaskState) => void;
  /** 延后任务启动闸门（如窗口可见+空闲），未提供则就绪后立即执行 */
  deferredStartGate?: Promise<void>;
}

/** 启动协调器对外接口 */
export interface StartupCoordinator {
  /** 执行关键阶段（幂等） */
  runCritical: () => Promise<void>;
  /** 执行延后阶段（幂等；会等待关键阶段与启动闸门） */
  runDeferred: () => Promise<void>;
  /** 是否已放行渲染层 */
  isReady: () => boolean;
  /** 延后阶段是否已开始执行 */
  isDeferredStarted: () => boolean;
  /** 是否已取消 */
  isCancelled: () => boolean;
  /** 取消尚未执行的任务（关闭应用时调用） */
  cancel: () => void;
  /** 获取全部任务状态快照 */
  getTaskStates: () => StartupTaskState[];
}

/** 取消感知的延迟等待：取消时立即结束并清理定时器 */
function delayWithCancel(
  delayMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (delayMs <= 0 || signal.aborted) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    /** 是否已收尾 */
    let settled = false;

    /** 收尾：清理定时器与监听后放行 */
    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };

    const timer = setTimeout(finish, delayMs);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/**
 * 让出一次事件循环：把后续任务推到下一个宏任务，
 * 避免多个同步耗时任务在同一次 tick 里串行占满主线程，导致 RPC/IPC 排队。
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}

/**
 * 创建启动协调器。
 * 关键任务串行执行并保留声明顺序；延后任务在放行后串行执行，单个失败重试耗尽后不阻断后续任务。
 */
export function createStartupCoordinator(
  options: StartupCoordinatorOptions,
): StartupCoordinator {
  /** 关键阶段任务（保持声明顺序） */
  const criticalTasks = options.tasks.filter((task) => task.phase === 'critical');
  /** 延后阶段任务（保持声明顺序） */
  const deferredTasks = options.tasks.filter((task) => task.phase === 'deferred');
  /** 取消控制器 */
  const abortController = new AbortController();
  /** 任务状态表：按任务名索引，初始 pending */
  const stateMap = new Map<string, StartupTaskState>(
    options.tasks.map((task) => [
      task.name,
      { name: task.name, phase: task.phase, status: 'pending', attempts: 0 },
    ]),
  );
  // info 初始化即广播一次 pending 快照，便于外部日志观察完整状态流转
  for (const task of options.tasks) {
    const initial = stateMap.get(task.name);
    if (initial) {
      options.onTaskStatusChange?.({ ...initial });
    }
  }

  /** 关键阶段执行 Promise（并发调用复用） */
  let criticalPromise: Promise<void> | null = null;
  /** 延后阶段执行 Promise（并发调用复用） */
  let deferredPromise: Promise<void> | null = null;
  /** 是否已放行 */
  let ready = false;
  /** 延后阶段是否已开始 */
  let deferredStarted = false;
  /** 是否已取消 */
  let cancelled = false;

  /** 更新任务状态并通知外部观测 */
  const updateState = (
    task: StartupTask,
    patch: Partial<Pick<StartupTaskState, 'status' | 'attempts' | 'error'>>,
  ): StartupTaskState => {
    const current = stateMap.get(task.name);
    const next: StartupTaskState = {
      name: task.name,
      phase: task.phase,
      status: patch.status ?? current?.status ?? 'pending',
      attempts: patch.attempts ?? current?.attempts ?? 0,
      error: patch.error,
    };
    stateMap.set(task.name, next);
    options.onTaskStatusChange?.({ ...next });
    return next;
  };

  /** 任务执行上下文（复用同一取消信号） */
  const taskContext: StartupTaskContext = {
    signal: abortController.signal,
    isCancelled: () => cancelled,
  };

  /** 单个任务执行结果 */
  interface TaskOutcome {
    /** 是否最终失败 */
    failed: boolean;
    /** 失败原因 */
    error?: unknown;
  }

  /** 收敛单个任务：按重试策略执行，取消时跳过，失败交由调用方决定是否抛出 */
  const runSingleTask = async (task: StartupTask): Promise<TaskOutcome> => {
    if (cancelled) {
      updateState(task, { status: 'skipped', attempts: 0 });
      return { failed: false };
    }
    const maxAttempts = Math.max(1, Math.floor(task.retry?.maxAttempts ?? 1));
    const retryDelayMs = Math.max(0, task.retry?.delayMs ?? 0);
    let attempts = 0;
    let lastError: unknown;
    while (attempts < maxAttempts) {
      if (cancelled) {
        updateState(task, { status: 'skipped', attempts });
        return { failed: false };
      }
      attempts += 1;
      updateState(task, { status: 'running', attempts, error: undefined });
      try {
        await task.run(taskContext);
        updateState(task, { status: 'succeeded', attempts, error: undefined });
        return { failed: false };
      } catch (error) {
        lastError = error;
        updateState(task, { status: 'pending', attempts, error });
        if (cancelled || attempts >= maxAttempts) {
          break;
        }
        await delayWithCancel(retryDelayMs, abortController.signal);
      }
    }
    if (cancelled) {
      updateState(task, { status: 'skipped', attempts, error: lastError });
      return { failed: false };
    }
    updateState(task, { status: 'failed', attempts, error: lastError });
    return { failed: true, error: lastError };
  };

  /** 按顺序串行执行任务；fatal 为 true 时首个失败向上抛出，否则交给 onTaskError 后继续 */
  const runTasks = async (
    tasks: StartupTask[],
    fatal: boolean,
  ): Promise<void> => {
    for (const task of tasks) {
      const outcome = await runSingleTask(task);
      if (outcome.failed) {
        if (fatal) {
          throw outcome.error;
        }
        options.onTaskError?.(task, outcome.error);
      }
      // info 任务间让出事件循环：让启动期的 RPC/IPC 与定时器有机会得到处理，不等整条链跑完
      await yieldToEventLoop();
    }
  };

  /** 执行关键阶段；strict 模式把延后任务并入关键阶段后再统一放行 */
  const runCritical = (): Promise<void> => {
    if (!criticalPromise) {
      criticalPromise = (async () => {
        await runTasks(criticalTasks, true);
        if (options.mode === 'strict') {
          await runTasks(deferredTasks, false);
        }
        if (!ready && !cancelled) {
          ready = true;
          await options.onReady();
        }
      })();
    }
    return criticalPromise;
  };

  /** 等待启动闸门；取消时立即越过，交由任务循环标记跳过 */
  const waitStartGate = async (): Promise<void> => {
    if (!options.deferredStartGate) {
      return;
    }
    if (cancelled) {
      return;
    }
    await new Promise<void>((resolve) => {
      /** 收尾：移除取消监听后放行 */
      const finish = (): void => {
        abortController.signal.removeEventListener('abort', finish);
        resolve();
      };
      abortController.signal.addEventListener('abort', finish, { once: true });
      void options.deferredStartGate?.then(finish, finish);
    });
  };

  /** 执行延后阶段；关键阶段失败时不执行，避免在未就绪状态下做后台补偿 */
  const runDeferred = (): Promise<void> => {
    if (!deferredPromise) {
      deferredPromise = (async () => {
        try {
          await runCritical();
        } catch {
          return;
        }
        if (options.mode === 'strict') {
          deferredStarted = true;
          return;
        }
        await waitStartGate();
        deferredStarted = true;
        await runTasks(deferredTasks, false);
      })();
    }
    return deferredPromise;
  };

  return {
    runCritical,
    runDeferred,
    isReady: () => ready,
    isDeferredStarted: () => deferredStarted,
    isCancelled: () => cancelled,
    cancel: () => {
      if (cancelled) {
        return;
      }
      cancelled = true;
      // info 立即把尚未开始的任务标记为跳过，保证状态观测与取消动作一致
      for (const task of options.tasks) {
        const state = stateMap.get(task.name);
        if (state && state.status === 'pending') {
          updateState(task, { status: 'skipped', attempts: state.attempts });
        }
      }
      abortController.abort();
    },
    getTaskStates: () =>
      options.tasks.map((task) => {
        const state = stateMap.get(task.name);
        return state
          ? { ...state }
          : {
              name: task.name,
              phase: task.phase,
              status: 'pending' as StartupTaskStatus,
              attempts: 0,
            };
      }),
  };
}
