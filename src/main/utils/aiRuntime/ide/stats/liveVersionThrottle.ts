/**
 * liveVersionThrottle — 活体数据版本节流（洋葱圈纯核心）
 * 存储层每次提交数据都请求版本递增；1s 内的多次请求合并为一次递增（首个请求立即生效），
 * 订阅方据此重取数据，避免高频写入引发请求风暴。
 * 定时器与时间源可注入，便于确定性测试。
 */

/** 版本递增最小间隔（毫秒） */
export const VERSION_THROTTLE_MS = 1000;

/** 节流器依赖（可注入定时器与时间源） */
export interface LiveVersionDeps {
  /** 当前时间（毫秒） */
  now: () => number;
  /** 延迟调度（返回取消函数） */
  schedule: (callback: () => void, delayMs: number) => () => void;
}

/** 版本订阅者 */
export type LiveVersionListener = (version: number) => void;

/** 默认依赖（真实时间与 setTimeout） */
const DEFAULT_DEPS: LiveVersionDeps = {
  now: () => Date.now(),
  schedule: (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    timer.unref?.();
    return () => clearTimeout(timer);
  },
};

/**
 * 活体版本节流器：请求递增 → 立即或（节流窗口内）合并到窗口结束的一次递增
 */
export class LiveVersionThrottle {
  private readonly deps: LiveVersionDeps;
  private readonly throttleMs: number;
  private readonly listeners = new Set<LiveVersionListener>();
  private currentVersion = 1;
  private lastBumpAt = 0;
  private cancelPending: (() => void) | null = null;

  constructor(options?: { throttleMs?: number; deps?: LiveVersionDeps }) {
    this.throttleMs = options?.throttleMs ?? VERSION_THROTTLE_MS;
    this.deps = options?.deps ?? DEFAULT_DEPS;
  }

  /** 当前数据版本 */
  version(): number {
    return this.currentVersion;
  }

  /** 订阅版本变化（返回退订函数） */
  subscribe(listener: LiveVersionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 请求一次版本递增（节流窗口内合并为一次） */
  request(): void {
    if (this.cancelPending) {
      // info 已排队：窗口结束统一递增，本次请求被合并
      return;
    }
    const wait = Math.max(0, this.lastBumpAt + this.throttleMs - this.deps.now());
    if (wait === 0) {
      this.bump();
      return;
    }
    this.cancelPending = this.deps.schedule(() => {
      this.cancelPending = null;
      this.bump();
    }, wait);
  }

  /** 立即递增（绕过节流；测试与显式刷新用） */
  bumpNow(): number {
    if (this.cancelPending) {
      this.cancelPending();
      this.cancelPending = null;
    }
    this.bump();
    return this.currentVersion;
  }

  /** 释放挂起定时器 */
  dispose(): void {
    if (this.cancelPending) {
      this.cancelPending();
      this.cancelPending = null;
    }
    this.listeners.clear();
  }

  /** 递增版本并通知订阅者 */
  private bump(): void {
    this.currentVersion += 1;
    this.lastBumpAt = this.deps.now();
    for (const listener of this.listeners) {
      try {
        listener(this.currentVersion);
      } catch {
        // info 单个订阅者失败不影响其他订阅者
      }
    }
  }
}
