/**
 * relayRetryCore — 协作 relay 共享重连退避原语（纯逻辑）
 *
 * 口径：
 * - 指数退避：1s 起、30s 封顶，叠加 ±25% 抖动，避免多客户端同时重连；
 * - 单定时器语义：重复 schedule 只保留最后一次，clear 后不再触发；
 * - 定时器与随机源可注入，便于确定性测试与宿主复用。
 */

/** 基础退避毫秒 */
export const RELAY_RETRY_BASE_MS = 1000;

/** 最大退避毫秒 */
export const RELAY_RETRY_MAX_MS = 30_000;

/** 抖动比例（±25%） */
export const RELAY_RETRY_JITTER_RATIO = 0.25;

/** 退避依赖（可注入定时器与随机源） */
export interface RelayRetryDeps {
  /** 延迟调度（返回定时器句柄） */
  setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  /** 取消调度 */
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
  /** 随机源（0 到 1） */
  random: () => number;
  /** 基础退避毫秒 */
  baseMs: number;
  /** 最大退避毫秒 */
  maxMs: number;
}

/** 默认退避依赖 */
const DEFAULT_DEPS: RelayRetryDeps = {
  setTimeout: (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    return timer;
  },
  clearTimeout: (handle) => {
    clearTimeout(handle);
  },
  random: () => Math.random(),
  baseMs: RELAY_RETRY_BASE_MS,
  maxMs: RELAY_RETRY_MAX_MS,
};

/**
 * 共享重连退避器
 */
export class RelayRetry {
  private readonly deps: RelayRetryDeps;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps?: Partial<RelayRetryDeps>) {
    this.deps = { ...DEFAULT_DEPS, ...deps };
  }

  /** 是否处于重连计时中 */
  get pending(): boolean {
    return this.timer !== null;
  }

  /**
   * 安排一次重连：重复调用只保留最后一次
   *
   * @param attempt 重试序号（从 0 开始）
   * @param retry 到点执行的回调
   * @param maxMs 本次调用的退避上限（缺省使用依赖配置）
   */
  schedule(attempt: number, retry: () => void, maxMs?: number): void {
    this.clear();
    const limit = Math.max(0, maxMs ?? this.deps.maxMs);
    const exponential = this.deps.baseMs * 2 ** Math.max(0, attempt);
    const capped = Math.min(exponential, limit);
    const jitter = 1 + (this.deps.random() * 2 - 1) * RELAY_RETRY_JITTER_RATIO;
    const delay = Math.max(0, Math.round(capped * jitter));
    this.timer = this.deps.setTimeout(() => {
      this.timer = null;
      retry();
    }, delay);
  }

  /** 取消挂起的重连（幂等） */
  clear(): void {
    if (!this.timer) {
      return;
    }
    this.deps.clearTimeout(this.timer);
    this.timer = null;
  }
}
