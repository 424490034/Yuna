// info stream 模块 barrel 导出
// info F15 流管理与多播增强

export { StreamBuffer } from './StreamBuffer';
export { KeyedMutex } from './KeyedMutex';
export { SseListener } from './listeners/SseListener';
// info TraceFlushListener - 流终态时自动 flush trace span 到磁盘
export { TraceFlushListener } from './listeners/TraceFlushListener';
// info TD4: buildCompactReplay 从 StreamManager.ts 拆分至独立模块
export { buildCompactReplay } from './compactReplay';
// info P0-C: 流生命周期策略
export {
  chatStreamLifecycle,
  promptStreamLifecycle,
  createChatStreamLifecycle,
  type StreamLifecycle,
} from './lifecycle/StreamLifecycle';

// info StreamManager 单例 + 导出
import { StreamManager } from './StreamManager';
import type { StreamManagerConfig } from './StreamManager';

export { StreamManager };
// info 重新导出 StreamManagerConfig 类型，供 getStreamManager 参数引用
export type { StreamManagerConfig } from './StreamManager';

let streamManagerInstance: StreamManager | null = null;

// info 默认配置（无 traceStorageService，保持向后兼容）
const DEFAULT_STREAM_CONFIG: StreamManagerConfig = {};

// info 获取 StreamManager 单例
// info 首次调用可传入 config 注入 traceStorageService 等配置（仅首次生效）
// info 后续调用传入 config 会被忽略（单例已创建）
export function getStreamManager(config?: StreamManagerConfig): StreamManager {
  if (!streamManagerInstance) {
    streamManagerInstance = new StreamManager(config ?? DEFAULT_STREAM_CONFIG);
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
