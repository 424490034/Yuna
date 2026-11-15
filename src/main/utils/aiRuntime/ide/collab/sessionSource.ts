/**
 * 把现有 IDE 对话会话接入协作协议：读取进程内会话缓存并订阅线程事件。
 * 只共享当前已加载会话，未加载/已释放的会话明确返回不可用。
 */
import { getCachedSessionEntries } from '../session/sessionStoreCore';
import { subscribeIdeChatThreadEvents } from '../chat/ideChatThreadEventBus';
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
} from '../chat/structuredAssistantCore';
import type { CollabEntry } from './types';

/** 会话数据源 */
export interface CollabSessionSource {
  /** 读取会话条目；未加载时返回 undefined */
  readEntries(sessionId: string): readonly CollabEntry[] | undefined;
  /** 订阅会话变化；返回取消函数 */
  subscribe(sessionId: string, sink: () => void): () => void;
}

/** 渲染块（只保留共享视图可展示的字段） */
type ProjectedBlock = Record<string, unknown>;

/**
 * 把结构化助手消息投影为可展示块。
 * 未结构化或解析失败时原样返回（保持旧行为），避免影响普通消息。
 */
export function projectSessionEntry(entry: CollabEntry): CollabEntry {
  const content = typeof entry.content === 'string' ? entry.content : '';
  if (entry.role !== 'assistant' || !isStructuredAssistantMessage(content)) {
    return entry;
  }
  const payload = parseAgentAssistantPayload(content);
  if (!payload) {
    return entry;
  }
  const blocks: ProjectedBlock[] = [];
  for (const part of payload.parts) {
    if (part.type === 'text') {
      if (part.text) {
        blocks.push({ type: 'text', text: part.text });
      }
      continue;
    }
    if (part.type === 'tool') {
      blocks.push({
        type: 'tool-call',
        toolCallId: part.toolUseId,
        toolName: part.name,
        input: part.args,
      });
      if (part.result !== undefined) {
        blocks.push({
          type: 'tool-result',
          toolCallId: part.toolUseId,
          toolName: part.name,
          output: part.result,
        });
      }
    }
  }
  if (blocks.length === 0) {
    return entry;
  }
  // info 共享视图优先读取 blocks；清空 content 避免结构化 JSON 原文进入只读流
  return { ...entry, blocks, content: '' };
}

/** 创建基于现有 IDE 会话缓存的数据源 */
export function createIdeSessionSource(): CollabSessionSource {
  return {
    readEntries(sessionId: string): readonly CollabEntry[] | undefined {
      const cached = getCachedSessionEntries(sessionId);
      if (!cached) {
        return undefined;
      }
      return cached.map((entry) => projectSessionEntry(entry as unknown as CollabEntry));
    },
    subscribe(sessionId: string, sink: () => void): () => void {
      return subscribeIdeChatThreadEvents(sessionId, () => sink());
    },
  };
}
