// info ACP stdin 排水写：写返回 false（缓冲满）时按序排队，等 drain 后继续写
// info 有界：积压字节超过上限直接拒绝，避免上游无界缓存导致内存上涨

import type { Writable } from 'node:stream';

/** stdin 积压字节上限默认值（16MiB） */
export const DEFAULT_MAX_STDIN_BACKLOG_BYTES = 16 * 1024 * 1024;

/** 排水写构造入参 */
export interface StdinDrainWriterOptions {
  // info 目标可写流（不可用时全部写入返回 false）
  stream: Writable | null;
  // info 积压字节上限
  maxBacklogBytes?: number;
  // info 积压越界回调（只触发一次，直到积压回落）
  onOverflow?: () => void;
}

// info 有序排水写
export class StdinDrainWriter {
  // info 目标可写流
  private readonly stream: Writable | null;
  // info 积压字节上限
  private readonly maxBacklogBytes: number;
  // info 越界回调
  private readonly onOverflow?: () => void;
  // info 待写积压（有序）
  private backlog: string[] = [];
  // info 积压字节数
  private backlogBytes = 0;
  // info 是否处于等待 drain（上一次 write 返回 false）
  private blocked = false;
  // info 是否已关闭
  private closed = false;
  // info 越界是否已通知
  private overflowNotified = false;
  // info drain 监听器（用于释放时解绑）
  private readonly handleDrainBound: () => void;

  constructor(options: StdinDrainWriterOptions) {
    this.stream = options.stream;
    this.maxBacklogBytes =
      typeof options.maxBacklogBytes === 'number' &&
      Number.isFinite(options.maxBacklogBytes) &&
      options.maxBacklogBytes > 0
        ? Math.floor(options.maxBacklogBytes)
        : DEFAULT_MAX_STDIN_BACKLOG_BYTES;
    this.onOverflow = options.onOverflow;
    this.handleDrainBound = () => this.handleDrain();
    this.stream?.on('drain', this.handleDrainBound);
    this.stream?.once('close', () => this.close());
  }

  // info 写入一段负载：true 表示已写出或已安全排队；false 表示流不可用或积压越界
  write(payload: string): boolean {
    if (this.closed || !this.stream || !this.stream.writable) {
      return false;
    }
    if (this.blocked) {
      return this.enqueue(payload);
    }
    try {
      if (!this.stream.write(payload)) {
        this.blocked = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  // info 当前积压字节数（诊断/测试）
  backlogByteCount(): number {
    return this.backlogBytes;
  }

  // info 释放：解绑监听并丢弃积压
  dispose(): void {
    this.closed = true;
    this.backlog = [];
    this.backlogBytes = 0;
    this.stream?.off('drain', this.handleDrainBound);
  }

  // info 积压入队；越界直接拒绝并通知
  private enqueue(payload: string): boolean {
    if (this.backlogBytes + payload.length > this.maxBacklogBytes) {
      if (!this.overflowNotified) {
        this.overflowNotified = true;
        this.onOverflow?.();
      }
      return false;
    }
    this.backlog.push(payload);
    this.backlogBytes += payload.length;
    return true;
  }

  // info drain 后按序排空积压
  private handleDrain(): void {
    this.blocked = false;
    this.overflowNotified = false;
    if (this.closed || !this.stream || !this.stream.writable) {
      this.backlog = [];
      this.backlogBytes = 0;
      return;
    }
    while (!this.blocked && this.backlog.length > 0) {
      const next = this.backlog[0];
      if (next === undefined) {
        break;
      }
      this.backlog.shift();
      this.backlogBytes -= next.length;
      try {
        if (!this.stream.write(next)) {
          this.blocked = true;
        }
      } catch {
        this.closed = true;
        this.backlog = [];
        this.backlogBytes = 0;
        return;
      }
    }
  }

  // info 流关闭后收敛
  private close(): void {
    this.closed = true;
    this.backlog = [];
    this.backlogBytes = 0;
    this.stream?.off('drain', this.handleDrainBound);
  }
}
