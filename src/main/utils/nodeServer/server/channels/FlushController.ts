/**
 * info 通用节流刷写控制器
 *
 * 纯调度原语，管理定时器节流、互斥守卫刷写、以及冲突时重新刷写。
 * 不包含业务逻辑 —— 实际的刷写工作通过回调函数提供。
 *
 * 参考：Cherry Studio FlushController
 */

// info 默认最小刷写间隔（毫秒）
const DEFAULT_THROTTLE_MS = 200;

// info 长时间间隔后首次更新延迟（毫秒），确保首次可见包含有意义文本
const LONG_GAP_THRESHOLD_MS = 2000;
const BATCH_AFTER_GAP_MS = 300;

export class FlushController {
  // info 是否正在刷写中
  private flushInProgress = false;
  // info 等待刷写完成的回调
  private flushResolvers: Array<() => void> = [];
  // info 是否需要重新刷写
  private needsReflush = false;
  // info 待执行的刷写定时器
  private pendingFlushTimer: ReturnType<typeof setTimeout> | null = null;
  // info 上次更新时间
  private lastUpdateTime = 0;
  // info 是否已完成
  private _completed = false;

  constructor(private readonly doFlush: () => Promise<void>) {}

  // info 标记控制器为已完成
  complete(): void {
    this._completed = true;
  }

  get isCompleted(): boolean {
    return this._completed;
  }

  // info 取消待执行的刷写定时器
  cancelPendingFlush(): void {
    if (this.pendingFlushTimer) {
      clearTimeout(this.pendingFlushTimer);
      this.pendingFlushTimer = null;
    }
  }

  // info 等待当前刷写完成
  waitForFlush(): Promise<void> {
    if (!this.flushInProgress) return Promise.resolve();
    return new Promise<void>((resolve) => this.flushResolvers.push(resolve));
  }

  // info 执行刷写（互斥守卫，冲突时重新刷写）
  async flush(): Promise<void> {
    if (this.flushInProgress || this._completed) {
      if (this.flushInProgress && !this._completed) this.needsReflush = true;
      return;
    }
    this.flushInProgress = true;
    this.needsReflush = false;
    this.lastUpdateTime = Date.now();
    try {
      await this.doFlush();
      this.lastUpdateTime = Date.now();
    } finally {
      this.flushInProgress = false;
      const resolvers = this.flushResolvers;
      this.flushResolvers = [];
      for (const resolve of resolvers) resolve();

      if (this.needsReflush && !this._completed && !this.pendingFlushTimer) {
        this.needsReflush = false;
        this.pendingFlushTimer = setTimeout(() => {
          this.pendingFlushTimer = null;
          void this.flush();
        }, 0);
      }
    }
  }

  // info 节流更新入口
  async throttledUpdate(throttleMs = DEFAULT_THROTTLE_MS): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastUpdateTime;

    if (elapsed >= throttleMs) {
      this.cancelPendingFlush();
      if (elapsed > LONG_GAP_THRESHOLD_MS) {
        this.lastUpdateTime = now;
        this.pendingFlushTimer = setTimeout(() => {
          this.pendingFlushTimer = null;
          void this.flush();
        }, BATCH_AFTER_GAP_MS);
      } else {
        await this.flush();
      }
    } else if (!this.pendingFlushTimer) {
      const delay = throttleMs - elapsed;
      this.pendingFlushTimer = setTimeout(() => {
        this.pendingFlushTimer = null;
        void this.flush();
      }, delay);
    }
  }

  // info 重置（用于新的流式会话）
  reset(): void {
    this.cancelPendingFlush();
    this.flushInProgress = false;
    this.needsReflush = false;
    this._completed = false;
    this.lastUpdateTime = 0;
    this.flushResolvers = [];
  }
}