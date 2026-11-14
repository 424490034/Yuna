/**
 * 把现有 IDE 对话会话接入协作协议：读取进程内会话缓存并订阅线程事件。
 * 只共享当前已加载会话，未加载/已释放的会话明确返回不可用。
 */
import { getCachedSessionEntries } from '../session/sessionStoreCore';
import { subscribeIdeChatThreadEvents } from '../chat/ideChatThreadEventBus';
import type { CollabEntry } from './types';

/** 会话数据源 */
export interface CollabSessionSource {
  /** 读取会话条目；未加载时返回 undefined */
  readEntries(sessionId: string): readonly CollabEntry[] | undefined;
  /** 订阅会话变化；返回取消函数 */
  subscribe(sessionId: string, sink: () => void): () => void;
}

/** 创建基于现有 IDE 会话缓存的数据源 */
export function createIdeSessionSource(): CollabSessionSource {
  return {
    readEntries(sessionId: string): readonly CollabEntry[] | undefined {
      const cached = getCachedSessionEntries(sessionId);
      if (!cached) {
        return undefined;
      }
      return cached.map((entry) => entry as unknown as CollabEntry);
    },
    subscribe(sessionId: string, sink: () => void): () => void {
      return subscribeIdeChatThreadEvents(sessionId, () => sink());
    },
  };
}
