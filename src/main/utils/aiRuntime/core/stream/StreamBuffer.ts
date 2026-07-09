// info StreamBuffer — 环形缓冲区
// info 每个执行单元独立缓冲，支持 late-attach 重放
// info 超出 maxBufferChunks 时自动丢弃最旧 chunk

import type { StreamChunkPayload } from './types';

// info 默认最大缓冲 chunk 数
const DEFAULT_MAX_BUFFER_CHUNKS = 10000;

// info 环形缓冲区类
export class StreamBuffer {
  // info 内部 chunk 缓冲区
  private buffer: StreamChunkPayload[] = [];
  // info 因超出上限被丢弃的 chunk 计数
  private droppedChunks = 0;
  // info 缓冲上限
  private readonly maxBufferChunks: number;

  constructor(maxBufferChunks: number = DEFAULT_MAX_BUFFER_CHUNKS) {
    this.maxBufferChunks = maxBufferChunks;
  }

  // info 追加 chunk — 超出上限时丢弃最旧的（shift）
  push(payload: StreamChunkPayload): void {
    if (this.buffer.length >= this.maxBufferChunks) {
      this.buffer.shift();
      this.droppedChunks += 1;
    }
    this.buffer.push(payload);
  }

  // info 获取缓冲区快照 — 用于 late-attach 重放
  getSnapshot(): { chunks: StreamChunkPayload[]; droppedChunks: number } {
    return {
      chunks: [...this.buffer],
      droppedChunks: this.droppedChunks,
    };
  }

  // info 清空缓冲区 — 包括丢弃计数
  clear(): void {
    this.buffer = [];
    this.droppedChunks = 0;
  }

  // info 获取当前缓冲长度
  get length(): number {
    return this.buffer.length;
  }

  // info A11: 获取因溢出被丢弃的 chunk 总数（inspect 诊断用，避免 getSnapshot 复制整个缓冲区）
  get droppedCount(): number {
    return this.droppedChunks;
  }
}
