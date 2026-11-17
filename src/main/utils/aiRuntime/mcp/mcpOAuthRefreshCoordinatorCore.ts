/**
 * MCP OAuth 共享刷新协调核心。
 *
 * 口径：
 * - 同一 key 的并发刷新合并为一次，所有观察者共享同一结果；
 * - 观察者取消只解除自身等待，不接管、不中止仍有观察者的共享刷新；
 * - 全部观察者取消或超过 deadline 时中止底层刷新；晚到 rejection 始终被观察，不遗留悬挂。
 */

/** 默认刷新截止时间（毫秒） */
const DEFAULT_DEADLINE_MS = 30_000;

/** 刷新超时错误 */
export class McpOAuthRefreshTimeoutError extends Error {
  constructor(deadlineMs: number) {
    super(`MCP OAuth 刷新超过 ${deadlineMs}ms`);
    this.name = 'McpOAuthRefreshTimeoutError';
  }
}

/** 共享刷新入参 */
export interface McpOAuthRefreshRunOptions<T> {
  /** 共享键（同一 server 使用同一键） */
  key: string;
  /** 刷新任务（signal 用于取消 token 请求） */
  task: (signal: AbortSignal) => Promise<T>;
  /** 调用方取消信号 */
  signal?: AbortSignal;
  /** 截止时间 */
  deadlineMs?: number;
}

/** 等待者 */
interface Waiter {
  settled: boolean;
  cleanup: () => void;
  finish: (ok: boolean, value: unknown) => void;
}

/** 共享刷新条目 */
interface InflightRefresh {
  controller: AbortController;
  waiters: Set<Waiter>;
}

/** 构造取消错误 */
function abortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason;
  const error = new Error('MCP OAuth 刷新已取消');
  error.name = 'AbortError';
  return error;
}

/**
 * 共享刷新协调器：按 key 合并并发刷新并观察取消。
 */
export class McpOAuthRefreshCoordinator {
  /** 进行中的共享刷新 */
  private readonly inflight = new Map<string, InflightRefresh>();

  /**
   * 执行或加入一次共享刷新。
   * @param options 刷新入参
   * @returns 刷新结果
   */
  run<T>(options: McpOAuthRefreshRunOptions<T>): Promise<T> {
    if (options.signal?.aborted) {
      return Promise.reject(abortError(options.signal.reason));
    }
    const existing = this.inflight.get(options.key);
    if (existing && !existing.controller.signal.aborted) {
      return this.attach<T>(existing, options.signal);
    }
    // info 已中止但尚未结算的条目直接让位给新刷新，避免新调用者接到失败结果
    if (existing) this.inflight.delete(options.key);

    const controller = new AbortController();
    const inflight: InflightRefresh = { controller, waiters: new Set<Waiter>() };
    this.inflight.set(options.key, inflight);
    const deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS;
    const timer = setTimeout(() => {
      controller.abort(new McpOAuthRefreshTimeoutError(deadlineMs));
    }, deadlineMs);

    // info 底层任务与取消原因竞速：任务本身若不响应 signal，也不会拖住观察者
    const taskPromise = Promise.resolve().then(() => options.task(controller.signal));
    // info 晚到 rejection 必须被观察（竞速已结束后任务仍可能拒绝）
    void taskPromise.catch(() => {});
    const abortPromise = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => reject(abortError(controller.signal.reason)),
        { once: true },
      );
    });
    void Promise.race([taskPromise, abortPromise]).then(
      (value) => this.settle(options.key, inflight, true, value, timer),
      (error: unknown) => this.settle(options.key, inflight, false, error, timer),
    );

    return this.attach<T>(inflight, options.signal);
  }

  /** 注册观察者并返回其结果 */
  private attach<T>(inflight: InflightRefresh, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter = {
        settled: false,
        cleanup: () => signal?.removeEventListener('abort', onAbort),
        finish: (ok, value) => {
          if (waiter.settled) return;
          waiter.settled = true;
          if (ok) resolve(value as T);
          else reject(value);
        },
      };
      const onAbort = (): void => {
        if (waiter.settled) return;
        inflight.waiters.delete(waiter);
        waiter.cleanup();
        waiter.finish(false, abortError(signal?.reason));
        // info 已取消调用不接管共享刷新；仅当没有其他观察者时才中止底层刷新
        if (inflight.waiters.size === 0) {
          inflight.controller.abort(abortError(signal?.reason));
        }
      };
      inflight.waiters.add(waiter);
      signal?.addEventListener('abort', onAbort, { once: true });
      // info 监听注册后复查：覆盖“检查与注册之间”发生的取消
      if (signal?.aborted) onAbort();
    });
  }

  /** 结算共享刷新并通知全部观察者 */
  private settle(
    key: string,
    inflight: InflightRefresh,
    ok: boolean,
    value: unknown,
    timer: ReturnType<typeof setTimeout>,
  ): void {
    clearTimeout(timer);
    if (this.inflight.get(key) === inflight) {
      this.inflight.delete(key);
    }
    for (const waiter of [...inflight.waiters]) {
      waiter.cleanup();
      waiter.finish(ok, value);
    }
    inflight.waiters.clear();
  }
}
