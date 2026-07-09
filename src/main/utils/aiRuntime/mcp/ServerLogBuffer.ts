// info MCP Server 日志环形缓冲区
import type { McpServerLogEntry } from './types';

const DEFAULT_MAX_ENTRIES = 200;

export class ServerLogBuffer {
  private buffers = new Map<string, McpServerLogEntry[]>();
  private maxEntries: number;

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  append(serverId: string, entry: McpServerLogEntry): void {
    let buffer = this.buffers.get(serverId);
    if (!buffer) {
      buffer = [];
      this.buffers.set(serverId, buffer);
    }
    buffer.push(entry);
    if (buffer.length > this.maxEntries) {
      buffer.splice(0, buffer.length - this.maxEntries);
    }
  }

  get(serverId: string): McpServerLogEntry[] {
    const buffer = this.buffers.get(serverId);
    return buffer ? [...buffer] : [];
  }

  remove(serverId: string): void {
    this.buffers.delete(serverId);
  }

  clear(serverId: string): void {
    this.buffers.delete(serverId);
  }

  clearAll(): void {
    this.buffers.clear();
  }
}

export const mcpServerLogBuffer = new ServerLogBuffer();
