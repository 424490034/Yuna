/**
 * boundedStream — 有界流式回传
 * 生产者把条目交给有界队列：按批（默认 1024 条）投递，未确认批次数上限默认 8；
 * 队列满时生产者等待，等待期间每 10ms 轮询一次取消信号（避免进入无界阻塞队列）。
 * 慢消费者因此**暂停**生产者，而不是让内存无限增长。
 */

/** 单批最大条目数 */
export const STREAM_BATCH = 1024;
/** 等待确认的批次数上限（背压界） */
export const STREAM_QUEUE = 8;
/** 等待消费时取消检查的轮询间隔 */
export const STREAM_CANCEL_POLL_MS = 10;

/** 取消时抛出（生产者据此停止） */
export class StreamCancelledError extends Error {
  constructor(message = 'stream cancelled') {
    super(message);
    this.name = 'StreamCancelledError';
  }
}

/** 有界流配置 */
export interface BoundedStreamOptions<T> {
  /** 每批最大条目数 */
  batchSize?: number;
  /** 未确认批次数上限 */
  queueLimit?: number;
  /** 取消轮询间隔（毫秒） */
  cancelPollMs?: number;
  /** 消费一批（可异步/慢速） */
  emit: (batch: T[]) => void | Promise<void>;
  /** 取消检查（返回 true 即中止） */
  isCancelled?: () => boolean;
  /** 等待实现（测试可注入假定时器） */
  sleep?: (ms: number) => Promise<void>;
}

/** 流投递统计 */
export interface BoundedStreamStats {
  /** 已投递条目数 */
  delivered: number;
  /** 已投递批次数 */
  batches: number;
  /** 是否已被取消 */
  cancelled: boolean;
}

/** 有界批式流（生产者 push → 分批 emit，队列满即背压） */
export class BoundedMatchStream<T> {
  private readonly pending: T[] = [];
  private readonly inflight: Array<Promise<void>> = [];
  private readonly batchSize: number;
  private readonly queueLimit: number;
  private readonly cancelPollMs: number;
  private readonly emit: (batch: T[]) => void | Promise<void>;
  private readonly isCancelled: () => boolean;
  private readonly sleep: (ms: number) => Promise<void>;
  private cancelled = false;
  private delivered = 0;
  private batchCount = 0;

  constructor(options: BoundedStreamOptions<T>) {
    this.batchSize = Math.max(1, options.batchSize ?? STREAM_BATCH);
    this.queueLimit = Math.max(1, options.queueLimit ?? STREAM_QUEUE);
    this.cancelPollMs = Math.max(1, options.cancelPollMs ?? STREAM_CANCEL_POLL_MS);
    this.emit = options.emit;
    this.isCancelled = options.isCancelled ?? (() => false);
    this.sleep = options.sleep ?? defaultSleep;
  }

  /**
   * 推入一条条目；缓冲达到批大小即投递一批。
   * 队列已满时先等待（每 cancelPollMs 检查取消），被取消则抛 StreamCancelledError。
   */
  async push(item: T): Promise<void> {
    if (this.cancelled || this.isCancelled()) {
      throw new StreamCancelledError();
    }
    this.pending.push(item);
    if (this.pending.length >= this.batchSize) {
      await this.flush();
    }
  }

  /** 投递剩余缓冲并等待所有在途批次完成 */
  async finish(): Promise<BoundedStreamStats> {
    await this.flush();
    await Promise.all([...this.inflight]);
    return this.stats();
  }

  /** 取消：后续 push 立即失败，等待循环尽快退出 */
  cancel(): void {
    this.cancelled = true;
  }

  /** 当前统计 */
  stats(): BoundedStreamStats {
    return { delivered: this.delivered, batches: this.batchCount, cancelled: this.cancelled };
  }

  /** 把缓冲整体作为一批投递（空缓冲无操作） */
  private async flush(): Promise<void> {
    if (this.pending.length === 0) {
      return;
    }
    const batch = this.pending.splice(0, this.pending.length);
    await this.acquireSlot();
    this.batchCount += 1;
    this.delivered += batch.length;
    const task = Promise.resolve()
      .then(() => this.emit(batch))
      .then(
        () => undefined,
        () => undefined,
      );
    this.inflight.push(task);
    void task.then(() => {
      const at = this.inflight.indexOf(task);
      if (at >= 0) {
        this.inflight.splice(at, 1);
      }
    });
  }

  /** 等待队列空位；等待期间轮询取消信号 */
  private async acquireSlot(): Promise<void> {
    while (this.inflight.length >= this.queueLimit) {
      if (this.cancelled || this.isCancelled()) {
        throw new StreamCancelledError();
      }
      await this.sleep(this.cancelPollMs);
    }
  }
}

/** 默认等待实现 */
function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
