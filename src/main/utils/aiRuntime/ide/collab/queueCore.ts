/**
 * guest 发送队列预算：限制帧数与字节数，超限时优先丢弃旧的增量帧。
 * 快照帧只在没有其它可丢帧时才被丢弃，避免把正在加入的 guest 直接饿死。
 */
import type { CollabQueuedFrame } from './types';

/** 队列预算 */
export interface CollabQueueLimits {
  /** 最大帧数 */
  maxFrames: number;
  /** 最大字节数 */
  maxBytes: number;
}

/** 默认队列预算 */
export const DEFAULT_COLLAB_QUEUE_LIMITS: CollabQueueLimits = {
  maxFrames: 32,
  maxBytes: 1024 * 1024,
};

/** 入队结果 */
export interface CollabQueuePushResult {
  /** 是否接纳 */
  accepted: boolean;
  /** 因超限被丢弃帧的序号 */
  droppedSeqs: number[];
}

/** 估算 JSON 值序列化后的 UTF-8 字节数 */
export function estimateJsonBytes(value: unknown): number {
  try {
    const json = JSON.stringify(value);
    if (json === undefined) {
      return 0;
    }
    return new TextEncoder().encode(json).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** 有界帧队列（按入队顺序发送，未 ack 帧保留） */
export class CollabFrameQueue {
  private readonly limits: CollabQueueLimits;
  private readonly items: CollabQueuedFrame[] = [];
  private totalBytes = 0;
  private lastCursor = 0;
  private ackedCursor = 0;

  constructor(limits: CollabQueueLimits = DEFAULT_COLLAB_QUEUE_LIMITS) {
    this.limits = {
      maxFrames: Math.max(1, Math.floor(limits.maxFrames)),
      maxBytes: Math.max(1, Math.floor(limits.maxBytes)),
    };
  }

  /** 当前帧数 */
  get size(): number {
    return this.items.length;
  }

  /** 当前估算字节数 */
  get bytes(): number {
    return this.totalBytes;
  }

  /** 最新分配的服务端游标 */
  get nextCursor(): number {
    return this.lastCursor;
  }

  /** 已确认的服务端游标 */
  get confirmedCursor(): number {
    return this.ackedCursor;
  }

  /** 入队；超限时丢弃最旧的增量帧，返回被丢弃帧序号 */
  push(item: CollabQueuedFrame): CollabQueuePushResult {
    if (!Number.isFinite(item.bytes) || item.bytes > this.limits.maxBytes) {
      return { accepted: false, droppedSeqs: [] };
    }
    const cursor = typeof item.cursor === 'number' && item.cursor > 0 ? item.cursor : this.lastCursor + 1;
    this.lastCursor = Math.max(this.lastCursor, cursor);
    this.items.push({ ...item, cursor });
    this.totalBytes += item.bytes;
    const droppedFrames: number[] = [];
    while (this.isOverBudget()) {
      const index = this.findDropIndex();
      if (index < 0) {
        break;
      }
      const [removed] = this.items.splice(index, 1);
      if (removed) {
        this.totalBytes -= removed.bytes;
        droppedFrames.push(removed.frame.seq);
      }
    }
    return { accepted: true, droppedSeqs: droppedFrames };
  }

  /** 读取全部未确认帧（不修改队列） */
  poll(): CollabQueuedFrame[] {
    return [...this.items];
  }

  /** 确认游标之前的帧并丢弃；返回被丢弃的帧 */
  ack(cursor: number): CollabQueuedFrame[] {
    if (!Number.isFinite(cursor)) {
      return [];
    }
    const target = Math.min(Math.floor(cursor), this.lastCursor);
    if (target <= this.ackedCursor) {
      return [];
    }
    this.ackedCursor = target;
    const dropped: CollabQueuedFrame[] = [];
    const kept: CollabQueuedFrame[] = [];
    for (const item of this.items) {
      const itemCursor = item.cursor ?? 0;
      if (itemCursor <= this.ackedCursor) {
        this.totalBytes -= item.bytes;
        dropped.push(item);
      } else {
        kept.push(item);
      }
    }
    this.items.length = 0;
    this.items.push(...kept);
    return dropped;
  }

  /** 清空全部帧与游标（重同步/换房时调用） */
  clear(): void {
    this.items.length = 0;
    this.totalBytes = 0;
    this.lastCursor = 0;
    this.ackedCursor = 0;
  }

  /** 取出全部帧并清空队列 */
  drain(): CollabQueuedFrame[] {
    const out = [...this.items];
    this.items.length = 0;
    this.totalBytes = 0;
    return out;
  }

  /** 查看队首帧 */
  peek(): CollabQueuedFrame | undefined {
    return this.items[0];
  }

  /** 判断是否超预算 */
  private isOverBudget(): boolean {
    return this.items.length > this.limits.maxFrames || this.totalBytes > this.limits.maxBytes;
  }

  /** 找到可丢弃的帧：优先增量/状态帧，最后才丢快照 */
  private findDropIndex(): number {
    const incremental = this.items.findIndex((item) => item.kind !== 'snapshot');
    return incremental >= 0 ? incremental : this.items.length > 1 ? 0 : -1;
  }
}
