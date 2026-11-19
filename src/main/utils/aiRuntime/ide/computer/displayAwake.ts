// info 显示常亮断言：轮次活动按需持有，轮次外活动按宽限期自动释放
// info 断言由平台提供者真实取得；不可用时如实返回未持有，绝不伪造常亮

/** 断言种类 */
export type DisplayKeeperKind = 'windows' | 'macos' | 'unsupported';

/** 已取得的显示常亮断言 */
export interface DisplayAwakeHold {
  stop(): void;
}

/** 平台显示常亮提供者 */
export interface DisplayAwakeKeeper {
  /** 提供者种类 */
  readonly kind: DisplayKeeperKind;
  /** 不可用原因；可用时为 null */
  readonly reason: string | null;
  /** 取得断言；平台不可用或启动失败返回 null */
  start(): DisplayAwakeHold | null;
  /** 断言进程 pid（不可用时返回 undefined） */
  pid(): number | undefined;
}

/** 显示常亮选项 */
export interface DisplayAwakeOptions {
  /** 平台提供者 */
  keeper: DisplayAwakeKeeper;
  /** 轮次外活动宽限期（毫秒） */
  graceMs?: number;
}

/** 轮次外活动默认宽限期（毫秒） */
export const DISPLAY_AWAKE_GRACE_MS = 5 * 60 * 1000;

/** 显示常亮断言状态机 */
export class DisplayAwake {
  /** 平台提供者 */
  readonly #keeper: DisplayAwakeKeeper;

  /** 宽限期（毫秒） */
  readonly #graceMs: number;

  /** 当前断言 */
  #hold: DisplayAwakeHold | null = null;

  /** 是否有轮次正在活动 */
  #armed = false;

  /** 当前断言是否由轮次持有 */
  #turnHolds = false;

  /** 宽限计时器 */
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: DisplayAwakeOptions) {
    this.#keeper = options.keeper;
    this.#graceMs = options.graceMs ?? DISPLAY_AWAKE_GRACE_MS;
  }

  /** 当前是否真实持有断言 */
  isHolding(): boolean {
    return this.#hold !== null;
  }

  /** 取得或复用断言；轮次活动时标记轮次持有 */
  hold(): boolean {
    this.#ensureHold();
    if (this.#armed && this.#hold) {
      this.#turnHolds = true;
    }
    this.#scheduleExpire();
    return this.#hold !== null;
  }

  /** 进入轮次：从此刻起的活动持有到轮次结束 */
  holdUntilReleased(): void {
    this.#armed = true;
  }

  /** 结束轮次：丢弃轮次持有的断言；轮次未活动的宽限断言保持不变 */
  releaseTurn(): boolean {
    this.#armed = false;
    const turnHolds = this.#turnHolds;
    this.#turnHolds = false;
    if (turnHolds) {
      this.#drop();
    }
    return turnHolds;
  }

  /** 宽限期到期：轮次未持有时释放 */
  expire(): void {
    if (!this.#turnHolds) {
      this.#drop();
    }
  }

  /** 无条件释放断言 */
  release(): void {
    this.#armed = false;
    this.#turnHolds = false;
    this.#drop();
  }

  /** 取得断言（不存在时向平台申请） */
  #ensureHold(): void {
    if (this.#hold) {
      return;
    }
    this.#hold = this.#keeper.start();
  }

  /** 释放断言并清除计时器 */
  #drop(): void {
    this.#clearTimer();
    const hold = this.#hold;
    this.#hold = null;
    hold?.stop();
  }

  /** 重置宽限计时器 */
  #scheduleExpire(): void {
    this.#clearTimer();
    // info 无真实断言时不需要计时器
    if (!this.#hold) {
      return;
    }
    const timer = setTimeout(() => {
      this.#timer = null;
      this.expire();
    }, this.#graceMs);
    timer.unref?.();
    this.#timer = timer;
  }

  /** 清除宽限计时器 */
  #clearTimer(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }
}
