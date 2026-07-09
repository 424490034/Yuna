// info shared/transport/ — 传输层 barrel 导出

// info ChatTransport 接口 + 相关类型（re-export from ai）
export type { ChatTransport, ChatRequestOptions, UIMessageChunk } from 'ai';

// info 具体实现
export { IpcChatTransport } from './IpcChatTransport';
export { SSEChatTransport } from './SSEChatTransport';
export { parseSSEStream } from './EventSourceStream';
export { RAFBuffer } from './RAFBuffer';
export { TopicStreamSubscription } from './TopicStreamSubscription';
export type { BranchId, ChunkConsumer } from './TopicStreamSubscription';
export {
  getStreamDispatchCoordinator,
  resetStreamDispatchCoordinator,
} from './streamDispatchCoordinator';
export type {
  StreamDispatchResult,
  StreamDispatchListener,
} from './streamDispatchCoordinator';
