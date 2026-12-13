/**
 * 把现有 IDE 对话会话接入协作协议：读取进程内会话缓存并订阅线程事件。
 * 只共享当前已加载会话，未加载/已释放的会话明确返回不可用。
 */
import { getCachedSessionEntries } from '../session/sessionStoreCore';
import { subscribeIdeChatThreadEvents } from '../chat/ideChatThreadEventBus';
import { onThreadActivityChange, readThreadActivity } from '../chat/threadActivityCore';
import { listPendingInteractionsForThread, onPendingInteractionChange } from '../chat/agentInteractionCore';
import { summarizePendingInput } from './collabInputCore';
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
} from '../chat/structuredAssistantCore';
import { COLLAB_CONTINUE_SHORTCUTS, type CollabEntry, type CollabSessionState } from './types';

/** 会话数据源 */
export interface CollabSessionSource {
  /** 读取会话条目；未加载时返回 undefined */
  readEntries(sessionId: string): readonly CollabEntry[] | undefined;
  /** 读取宿主会话活动态；老实现可缺省 */
  readState?(sessionId: string): CollabSessionState | undefined;
  /** 订阅会话变化（含条目与活动态）；返回取消函数 */
  subscribe(sessionId: string, sink: () => void): () => void;
}

/** 渲染块（只保留共享视图可展示的字段） */
type ProjectedBlock = Record<string, unknown>;

/** 投影结构化工具结果：仅保留文本/工具引用/图片元信息，不透出 provider 原始载荷 */
function projectToolResult(result: unknown): unknown {
  if (!Array.isArray(result)) {
    return result;
  }
  return result.map((item) => {
    if (!item || typeof item !== 'object') {
      return { type: 'unknown' };
    }
    const block = item as Record<string, unknown>;
    if (block.type === 'text' && typeof block.text === 'string') {
      return { type: 'text', text: block.text };
    }
    if (block.type === 'tool_reference' && typeof block.tool_name === 'string') {
      return { type: 'tool-reference', toolName: block.tool_name };
    }
    if (block.type === 'image') {
      const source =
        block.source && typeof block.source === 'object'
          ? (block.source as Record<string, unknown>)
          : {};
      const mediaType =
        typeof source.media_type === 'string'
          ? source.media_type
          : typeof source.mediaType === 'string'
            ? source.mediaType
            : '';
      const bytes = typeof source.data === 'string' ? Math.round((source.data.length * 3) / 4) : 0;
      return { type: 'image', mediaType, bytes };
    }
    return { type: 'unknown' };
  });
}

/** 投影上下文压缩记录：只发送摘要与压缩前 token 数 */
function projectCompactionEntry(entry: CollabEntry): CollabEntry | null {
  if (entry.kind !== 'compaction') {
    return null;
  }
  const summary = typeof entry.summary === 'string' ? entry.summary : '';
  if (!summary) {
    return null;
  }
  const block: ProjectedBlock = { type: 'compaction', summary };
  if (typeof entry.tokensBefore === 'number') {
    block.tokensBefore = entry.tokensBefore;
  }
  return {
    id: entry.id,
    parentId: entry.parentId,
    timestamp: entry.timestamp,
    kind: 'compaction',
    blocks: [block],
    content: '',
  };
}

/**
 * 把结构化助手消息投影为可展示块。
 * reasoning/tool/compaction 只保留展示字段，原始 provider 载荷不进入共享流。
 */
export function projectSessionEntry(entry: CollabEntry): CollabEntry {
  const compaction = projectCompactionEntry(entry);
  if (compaction) {
    return compaction;
  }
  const content = typeof entry.content === 'string' ? entry.content : '';
  if (entry.role !== 'assistant' || !isStructuredAssistantMessage(content)) {
    return entry;
  }
  const payload = parseAgentAssistantPayload(content);
  if (!payload) {
    return entry;
  }
  const blocks: ProjectedBlock[] = [];
  for (const reasoning of payload.reasoning ?? []) {
    const text = typeof reasoning.text === 'string' ? reasoning.text : '';
    if (text) {
      blocks.push({ type: 'thinking', text });
    }
  }
  for (const part of payload.parts) {
    if (part.type === 'text') {
      if (part.text) {
        blocks.push({ type: 'text', text: part.text });
      }
      continue;
    }
    blocks.push({
      type: 'tool-call',
      toolCallId: part.toolUseId,
      toolName: part.name,
      input: part.args,
    });
    const output =
      part.resultStructured !== undefined
        ? projectToolResult(part.resultStructured)
        : part.result;
    blocks.push({
      type: 'tool-result',
      toolCallId: part.toolUseId,
      toolName: part.name,
      output,
    });
  }
  // info 结构化载荷解析成功后清空 content，避免原始 JSON 原文进入只读流
  return {
    id: entry.id,
    parentId: entry.parentId,
    timestamp: entry.timestamp,
    kind: entry.kind,
    role: entry.role,
    blocks,
    content: '',
  };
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
    readState(sessionId: string): CollabSessionState {
      const activity = readThreadActivity(sessionId);
      // info 等待输入按实时挂起门归类，raw 载荷不透出，仅广播类型与标题
      const waiting = summarizePendingInput(listPendingInteractionsForThread(sessionId));
      return {
        continueShortcuts: [...COLLAB_CONTINUE_SHORTCUTS],
        isCompacting: activity.isCompacting,
        isRetrying: activity.isRetrying,
        inputRequired: waiting.inputRequired,
        inputKind: waiting.inputKind,
        waitingTitle: waiting.waitingTitle,
      };
    },
    subscribe(sessionId: string, sink: () => void): () => void {
      const offChat = subscribeIdeChatThreadEvents(sessionId, () => sink());
      // info 活动态变化同样驱动增量同步，保证压缩/重试状态能被 guest 及时感知
      const offActivity = onThreadActivityChange((threadId) => {
        if (threadId === sessionId) {
          sink();
        }
      });
      // info 挂起门开合驱动同步，让 guest 及时看到宿主等待类型结算
      const offPending = onPendingInteractionChange((threadId) => {
        if (threadId === sessionId) {
          sink();
        }
      });
      return () => {
        offChat();
        offActivity();
        offPending();
      };
    },
  };
}
