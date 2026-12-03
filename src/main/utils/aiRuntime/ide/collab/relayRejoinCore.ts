/**
 * relayRejoinCore — 协作 relay guest 自动重加入预算与超时常量（纯逻辑）。
 * 预算按 5 分钟滑动窗口统计，窗口内达到上限即判定耗尽，由会话层停止自动重试。
 */

/** 自动重加入统计窗口（5 分钟） */
export const RELAY_REJOIN_WINDOW_MS = 5 * 60 * 1000;

/** 窗口内允许的自动重加入次数 */
export const RELAY_REJOIN_MAX_ATTEMPTS = 3;

/** welcome 帧等待超时（30 秒） */
export const RELAY_WELCOME_TIMEOUT_MS = 30_000;

/** 快照分块进度超时（30 秒） */
export const RELAY_SNAPSHOT_PROGRESS_TIMEOUT_MS = 30_000;

/** 自动重加入状态 */
export type RelayRejoinState = 'active' | 'exhausted';

/** 计时器依赖（可注入，便于确定性测试） */
export interface RelayRejoinTimers {
  /** 延迟调度（返回定时器句柄） */
  setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  /** 取消调度 */
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
}

/** 预算配置 */
export interface RelayRejoinBudgetOptions {
  /** 统计窗口毫秒 */
  windowMs?: number;
  /** 窗口内最大次数 */
  maxAttempts?: number;
}

/** 自动重加入预算 */
export class RelayRejoinBudget {
  private readonly attempts: number[] = [];
  private readonly windowMs: number;
  private readonly maxAttempts: number;

  constructor(options?: RelayRejoinBudgetOptions) {
    this.windowMs = options?.windowMs ?? RELAY_REJOIN_WINDOW_MS;
    this.maxAttempts = options?.maxAttempts ?? RELAY_REJOIN_MAX_ATTEMPTS;
  }

  /** 窗口内已用次数 */
  used(now: number): number {
    this.prune(now);
    return this.attempts.length;
  }

  /** 窗口内剩余次数 */
  remaining(now: number): number {
    return Math.max(0, this.maxAttempts - this.used(now));
  }

  /** 是否已耗尽 */
  exhausted(now: number): boolean {
    return this.remaining(now) === 0;
  }

  /** 记录一次重加入；超出预算时返回 false 且不记录 */
  tryConsume(now: number): boolean {
    this.prune(now);
    if (this.attempts.length >= this.maxAttempts) {
      return false;
    }
    this.attempts.push(now);
    return true;
  }

  /** 清空窗口记录（用户主动重试时调用） */
  reset(): void {
    this.attempts.length = 0;
  }

  /** 丢弃窗口外的记录 */
  private prune(now: number): void {
    const boundary = now - this.windowMs;
    while (this.attempts.length > 0 && this.attempts[0] <= boundary) {
      this.attempts.shift();
    }
  }
}
