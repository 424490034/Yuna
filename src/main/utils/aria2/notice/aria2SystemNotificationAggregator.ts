import { aria2Logger } from '../../logger';
import type { Aria2NotificationRecord } from '../types/monitor';

/** 系统通知聚合窗口（毫秒） */
const DEFAULT_AGGREGATE_WINDOW_MS = 2000;

/**
 * 系统通知聚合器
 * 站内记录保持逐任务写入，系统弹窗按短窗口合并，避免批量任务刷屏
 */
export class Aria2SystemNotificationAggregator {
  /** 待合并通知 */
  private pending: Aria2NotificationRecord[] = [];

  /** 聚合定时器 */
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param emit 合并后的投递回调
   * @param windowMs 聚合窗口
   */
  constructor(
    private readonly emit: (records: Aria2NotificationRecord[]) => void,
    private readonly windowMs = DEFAULT_AGGREGATE_WINDOW_MS,
  ) {}

  /**
   * 加入一条待投递通知
   * @param record 通知记录
   */
  push(record: Aria2NotificationRecord): void {
    this.pending.push(record);
    if (this.timer) {
      return;
    }
    this.timer = setTimeout(() => {
      this.flush();
    }, this.windowMs);
  }

  /** 立即投递当前聚合结果 */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending.length === 0) {
      return;
    }
    const records = this.pending;
    this.pending = [];
    try {
      this.emit(records);
    } catch (error) {
      // 投递失败把本批记录放回队首，等待下次 push 触发的 flush 重试，避免整批丢失
      this.pending = [...records, ...this.pending];
      aria2Logger.warn(
        '[Aria2-Notice] 系统通知批量投递失败，本批记录已回队等待重试',
        error,
      );
    }
  }

  /** 停止聚合并丢弃未投递记录 */
  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = [];
  }
}
