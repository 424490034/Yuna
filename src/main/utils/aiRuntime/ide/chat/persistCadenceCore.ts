/**
 * persistCadenceCore — 持久化节奏控制纯核心（洋葱圈 Core 层）
 * ：防抖 + 最大脏龄双条件落盘——高频变更在防抖窗口内合并为一次 flush，
 * 同时保证脏数据自首次标脏起最迟 maxDirtyAgeMs 内必被刷新
 * （首脏时间不因后续标脏顺延，区别于朴素 debounce 的无限顺延）。
 * 时钟与定时器可注入，供测试用假时钟驱动。
 */

/** 节奏控制配置 */
export interface PersistCadenceOptions {
  /** 防抖窗口：最后一次标脏后等待该时长再 flush（毫秒） */
  debounceMs: number;
  /** 最大脏龄：自首次标脏起超过该时长强制 flush（毫秒） */
  maxDirtyAgeMs: number;
  /** 实际落盘动作（宿主注入；仅在确有脏数据时被调用） */
  flush: () => void;
  /** 时钟注入（测试用；缺省 Date.now） */
  now?: () => number;
  /** 定时器创建注入（测试用；缺省 setTimeout） */
  setTimer?: (fn: () => void, ms: number) => unknown;
  /** 定时器清除注入（测试用；缺省 clearTimeout） */
  clearTimer?: (handle: unknown) => void;
}

/** 持久化节奏控制器（实例级脏状态；线程安全性由宿主单线程事件循环保证） */
export class PersistCadence {
  private readonly options: PersistCadenceOptions;

  /** 当前是否有未落盘脏数据 */
  private dirty = false;

  /** 首次标脏时刻（最大脏龄基准；0 表示无脏数据） */
  private firstDirtyAt = 0;

  /** 待触发定时器句柄（undefined 表示无挂起定时器） */
  private handle: unknown = undefined;

  constructor(options: PersistCadenceOptions) {
    this.options = options;
  }

  /** 标脏并（重新）安排 flush：首次标脏记录基准时刻，后续标脏不顺延最大脏龄 */
  schedule(): void {
    const nowMs = this.now();
    if (!this.dirty) {
      this.dirty = true;
      this.firstDirtyAt = nowMs;
    }
    this.arm(nowMs);
  }

  /** 立即落盘（有脏数据时触发 flush 并清脏；无脏数据为空操作） */
  flushNow(): void {
    this.clearTimer();
    const wasDirty = this.dirty;
    this.dirty = false;
    this.firstDirtyAt = 0;
    if (wasDirty) {
      this.options.flush();
    }
  }

  /** 放弃当前脏数据并取消挂起定时器（不触发 flush；清空存储等丢弃语义场景用） */
  dispose(): void {
    this.clearTimer();
    this.dirty = false;
    this.firstDirtyAt = 0;
  }

  /** 是否存在未落盘脏数据 */
  get isDirty(): boolean {
    return this.dirty;
  }

  /** 安排定时器：防抖到期时刻与最大脏龄到期时刻取较早者 */
  private arm(nowMs: number): void {
    this.clearTimer();
    const debounceDue = nowMs + this.options.debounceMs;
    const ageDue = this.firstDirtyAt + this.options.maxDirtyAgeMs;
    const delay = Math.max(0, Math.min(debounceDue, ageDue) - nowMs);
    this.handle = this.setTimer(() => {
      this.handle = undefined;
      this.flushNow();
    }, delay);
  }

  /** 清除挂起定时器（无挂起时空操作） */
  private clearTimer(): void {
    if (this.handle !== undefined) {
      this.clearTimerFn(this.handle);
      this.handle = undefined;
    }
  }

  /** 时钟读取（注入回退 Date.now） */
  private get now(): () => number {
    return this.options.now ?? Date.now;
  }

  /** 定时器创建（注入回退 setTimeout） */
  private get setTimer(): (fn: () => void, ms: number) => unknown {
    return this.options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  }

  /** 定时器清除（注入回退 clearTimeout） */
  private get clearTimerFn(): (handle: unknown) => void {
    return (
      this.options.clearTimer ??
      ((handle: unknown) => clearTimeout(handle as NodeJS.Timeout))
    );
  }
}
