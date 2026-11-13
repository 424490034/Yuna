/**
 * 监控事件节流器
 * 同一时间窗口内只发送最新的载荷，避免高频采样导致 IPC 风暴
 */
export class MonitorEventThrottle<T> {
  /** 上次发送时间 */
  private lastSentAt = 0;
  /** 待发送载荷 */
  private pending: T | null = null;
  /** 尾随定时器 */
  private timer: NodeJS.Timeout | null = null;

  /**
   * @param intervalMs 最小发送间隔
   * @param send 发送回调
   */
  constructor(
    private readonly intervalMs: number,
    private readonly send: (payload: T) => void,
  ) {}

  /**
   * 推入最新载荷
   * @param payload 载荷
   */
  push(payload: T): void {
    this.pending = payload;
    const now = Date.now();
    const elapsed = now - this.lastSentAt;
    if (elapsed >= this.intervalMs) {
      this.flush();
      return;
    }
    if (this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.intervalMs - elapsed);
    this.timer.unref?.();
  }

  /**
   * 立即发送待发送载荷
   */
  flush(): void {
    if (this.pending === null) {
      return;
    }
    const payload = this.pending;
    this.pending = null;
    this.lastSentAt = Date.now();
    this.send(payload);
  }

  /**
   * 释放节流器
   */
  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }
}
