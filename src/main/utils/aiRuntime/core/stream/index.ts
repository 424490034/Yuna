// info stream 模块 barrel 导出
// info F15 流管理与多播增强

export { StreamBuffer } from './StreamBuffer';
export { KeyedMutex } from './KeyedMutex';
export { SseListener } from './listeners/SseListener';
// info TD4: buildCompactReplay 从 StreamManager.ts 拆分至独立模块
export { buildCompactReplay } from './compactReplay';

// info StreamManager 单例 + 导出
import { StreamManager } from './StreamManager';

export { StreamManager };

let streamManagerInstance: StreamManager | null = null;

// info 获取 StreamManager 单例
export function getStreamManager(): StreamManager {
  if (!streamManagerInstance) {
    streamManagerInstance = new StreamManager();
  }
  return streamManagerInstance;
}

// info 重置单例（仅用于测试）
export function resetStreamManager(): void {
  streamManagerInstance = null;
}

export type {
  ChatChunk,
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
  StreamStatus,
  StreamListener,
  ListenerKind,
  StreamExecution,
  ActiveStream,
  TopicSnapshot,
  ExecutionSnapshot,
  AttachResult,
} from './types';
