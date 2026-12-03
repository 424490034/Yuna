/**
 * liveVersionThrottle — 活体数据版本节流（洋葱圈纯核心）
 * 存储层每次提交数据都请求版本递增；1s 内的多次请求合并为一次递增（首个请求立即生效），
 * 订阅方据此重取数据，避免高频写入引发请求风暴。
 * 定时器与时间源可注入，便于确定性测试。
 */

/** 版本递增最小间隔（毫秒） */
export const VERSION_THROTTLE_MS = 1000;

/** 挂起递增最长等待（毫秒）：持续写入时兜底结算，避免永不触发 */
export const VERSION_MAX_WAIT_MS = 5000;

/** 全量同步期的降频间隔（毫秒） */
export const SYNCING_VERSION_THROTTLE_MS = 15_000;

/** 节流器选项 */
export interface LiveVersionThrottleOptions {
  /** 常规节流间隔（缺省 1s） */
  throttleMs?: number;
  /** 挂起最长等待（缺省 5s；<=0 关闭封顶） */
  maxWaitMs?: number;
  /** 全量同步期降频间隔（缺省 15s） */
  syncingThrottleMs?: number;
  /** 时间与调度依赖 */
  deps?: LiveVersionDeps;
}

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
  private readonly maxWaitMs: number;
  private readonly syncingThrottleMs: number;
  private readonly listeners = new Set<LiveVersionListener>();
  private currentVersion = 1;
  // info 起始无历史递增，首次请求立即生效
  private lastBumpAt = Number.NEGATIVE_INFINITY;
  private pendingSince: number | null = null;
  private fireAt: number | null = null;
  private cancelPending: (() => void) | null = null;
  private syncing = false;

  constructor(options?: LiveVersionThrottleOptions) {
    this.throttleMs = Math.max(0, options?.throttleMs ?? VERSION_THROTTLE_MS);
    this.maxWaitMs = options?.maxWaitMs ?? VERSION_MAX_WAIT_MS;
    this.syncingThrottleMs = Math.max(0, options?.syncingThrottleMs ?? SYNCING_VERSION_THROTTLE_MS);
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

  /** 当前是否处于全量同步降频期 */
  get isSyncing(): boolean {
    return this.syncing;
  }

  /**
   * 切换全量同步状态（同步期使用更长的节流间隔）
   *
   * @param syncing 是否处于全量同步
   */
  setSyncing(syncing: boolean): void {
    if (this.syncing === syncing) {
      return;
    }
    this.syncing = syncing;
    if (this.cancelPending && this.fireAt !== null) {
      this.reschedule(this.deps.now());
    }
  }

  /** 请求一次版本递增（节流窗口内合并为一次） */
  request(): void {
    const now = this.deps.now();
    if (!this.cancelPending) {
      this.pendingSince = now;
      const fireAt = this.computeFireAt(now);
      if (fireAt <= now) {
        this.pendingSince = null;
        this.bump();
        return;
      }
      this.scheduleFire(fireAt, now);
      return;
    }
    // info 已排队：仅当 max-wait 提前了结算点时才重排，避免请求风暴
    const fireAt = this.computeFireAt(now);
    if (this.fireAt !== null && fireAt < this.fireAt) {
      this.cancelPending();
      this.cancelPending = null;
      this.scheduleFire(fireAt, now);
    }
  }

  /** 立即递增（绕过节流；测试与显式刷新用） */
  bumpNow(): number {
    if (this.cancelPending) {
      this.cancelPending();
      this.cancelPending = null;
    }
    this.pendingSince = null;
    this.fireAt = null;
    this.bump();
    return this.currentVersion;
  }

  /** 释放挂起定时器 */
  dispose(): void {
    if (this.cancelPending) {
      this.cancelPending();
      this.cancelPending = null;
    }
    this.pendingSince = null;
    this.fireAt = null;
    this.listeners.clear();
  }

  /** 计算下一次结算时刻（受节流窗口与 max-wait 双约束） */
  private computeFireAt(now: number): number {
    const throttle = this.syncing ? this.syncingThrottleMs : this.throttleMs;
    const windowEnd = this.lastBumpAt + throttle;
    // info max-wait 为挂起批次的硬上限，防止持续写入导致永不结算
    const maxWaitEnd =
      this.maxWaitMs > 0 && this.pendingSince !== null
        ? this.pendingSince + this.maxWaitMs
        : windowEnd;
    return Math.max(now, Math.min(windowEnd, maxWaitEnd));
  }

  /** 安排结算定时器 */
  private scheduleFire(fireAt: number, now: number): void {
    this.fireAt = fireAt;
    this.cancelPending = this.deps.schedule(() => {
      this.cancelPending = null;
      this.fireAt = null;
      this.pendingSince = null;
      this.bump();
    }, Math.max(0, fireAt - now));
  }

  /** 按当前状态重排挂起结算 */
  private reschedule(now: number): void {
    if (!this.cancelPending || this.fireAt === null) {
      return;
    }
    const fireAt = this.computeFireAt(now);
    if (fireAt <= now) {
      this.cancelPending();
      this.cancelPending = null;
      this.fireAt = null;
      this.pendingSince = null;
      this.bump();
      return;
    }
    if (fireAt === this.fireAt) {
      return;
    }
    this.cancelPending();
    this.cancelPending = null;
    this.scheduleFire(fireAt, now);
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
