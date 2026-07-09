import type { ChannelLogEntry } from './types';

/**
 * info 渠道日志环形缓冲区
 *
 * 轻量级环形缓冲区，用于按渠道存储日志条目。
 * 参考：Cherry Studio ChannelLogBuffer
 */
export class ChannelLogBuffer {
  // info 最大条目数
  private maxEntries: number;
  // info 日志存储
  private logs: Map<string, ChannelLogEntry[]> = new Map();

  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
  }

  // info 追加日志条目
  append(channelId: string, entry: ChannelLogEntry): void {
    const list = this.logs.get(channelId) ?? [];
    list.push(entry);
    while (list.length > this.maxEntries) {
      list.shift();
    }
    this.logs.set(channelId, list);
  }

  // info 获取指定渠道的日志
  get(channelId: string): ChannelLogEntry[] {
    return [...(this.logs.get(channelId) ?? [])];
  }

  // info 移除指定渠道的日志
  remove(channelId: string): void {
    this.logs.delete(channelId);
  }
}

// info 单例导出
export const channelLogBuffer = new ChannelLogBuffer();