// info ACP update 合帧器：8-16ms 窗口内批量派发，严格保持入队顺序
// info 有界：积压达到硬上限立即冲刷；达到高水位通知调用方施加背压（暂停 stdout）

/** 合帧窗口默认值（毫秒；落在 8-16ms 区间） */
export const DEFAULT_UPDATE_BATCH_INTERVAL_MS = 12;

/** 积压硬上限默认值（达到即冲刷，防内存无界增长） */
export const DEFAULT_MAX_PENDING_UPDATES = 2048;

/** 高水位默认值（达到即回调 onHighWater，由调用方暂停上游） */
export const DEFAULT_UPDATE_HIGH_WATER = 256;

/** 合帧器构造入参 */
export interface OrderedUpdateBatcherOptions<T> {
  // info 逐条派发回调（按入队顺序）
  dispatch: (item: T) => void;
  // info 合帧窗口（毫秒）
  intervalMs?: number;
  // info 积压硬上限
  maxPending?: number;
  // info 高水位（暂停上游阈值）
  highWater?: number;
  // info 达到高水位回调（越线一次只触发一次，冲刷后再越线才会再次触发）
  onHighWater?: () => void;
  // info 积压清空回调（用于恢复上游）
  onDrained?: () => void;
}

// info 取非负整数配置（非法值回退默认）
function positiveInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

// info 有序 update 合帧器
export class OrderedUpdateBatcher<T> {
  // info 逐条派发回调
  private readonly dispatch: (item: T) => void;
  // info 合帧窗口
  private readonly intervalMs: number;
  // info 积压硬上限
  private readonly maxPending: number;
  // info 高水位
  private readonly highWater: number;
  // info 高水位回调
  private readonly onHighWater?: () => void;
  // info 清空回调
  private readonly onDrained?: () => void;
  // info 待派发积压（有序）
  private pending: T[] = [];
  // info 合帧定时器
  private timer: NodeJS.Timeout | null = null;
  // info 高水位是否已触发（防重复暂停上游）
  private highWaterRaised = false;
  // info 是否已释放
  private disposed = false;

  constructor(options: OrderedUpdateBatcherOptions<T>) {
    this.dispatch = options.dispatch;
    this.intervalMs = positiveInt(options.intervalMs, DEFAULT_UPDATE_BATCH_INTERVAL_MS);
    this.maxPending = positiveInt(options.maxPending, DEFAULT_MAX_PENDING_UPDATES);
    const highWater = positiveInt(options.highWater, DEFAULT_UPDATE_HIGH_WATER);
    // info 高水位不得超过硬上限，否则永远不会触发背压
    this.highWater = Math.min(highWater, this.maxPending);
    this.onHighWater = options.onHighWater;
    this.onDrained = options.onDrained;
  }

  // info 入队一条 update；达到硬上限立即冲刷
  enqueue(item: T): void {
    if (this.disposed) {
      return;
    }
    this.pending.push(item);
    if (this.pending.length >= this.maxPending) {
      this.flush();
      return;
    }
    if (this.pending.length >= this.highWater && !this.highWaterRaised) {
      this.highWaterRaised = true;
      this.onHighWater?.();
    }
    this.schedule();
  }

  // info 立即按序冲刷全部积压（正常回合终结/退出/控制消息前调用）
  flush(): void {
    this.clearTimer();
    if (this.pending.length === 0) {
      this.drainSignal();
      return;
    }
    const batch = this.pending;
    this.pending = [];
    for (const item of batch) {
      this.dispatch(item);
    }
    this.drainSignal();
  }

  // info 当前积压数量（诊断/测试）
  pendingCount(): number {
    return this.pending.length;
  }

  // info 释放：清定时器与积压（退出时调用，停止继续派发）
  dispose(): void {
    this.disposed = true;
    this.clearTimer();
    this.pending = [];
    this.drainSignal();
  }

  // info 安排合帧定时器
  private schedule(): void {
    if (this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.intervalMs);
    // info 合帧定时器不应阻止主进程退出
    this.timer.unref?.();
  }

  // info 清理合帧定时器
  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  // info 积压清空后恢复上游（只在高水位曾触发时回调）
  private drainSignal(): void {
    if (!this.highWaterRaised) {
      return;
    }
    this.highWaterRaised = false;
    this.onDrained?.();
  }
}
