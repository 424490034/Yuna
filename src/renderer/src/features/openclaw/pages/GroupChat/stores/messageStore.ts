/**
 * 群聊消息 Store
 * Zustand状态管理，含消息列表、流式响应状态、分页游标等
 * 集成流式渲染节流器（参照Botgroup.chat）和消息去重器
 */
import { create } from 'zustand';
import type {
  GroupMessage,
  GroupContentBlock,
  GroupContentBlockType,
  StreamingState,
} from '../types/message';
import { GroupMessageStatus, GroupContentBlockType as BlockType, GroupMessageSenderType } from '../types/message';
import { getStreamingRenderer } from '../utils/streamingRenderer';
import { getMessageDeduplicator } from '../utils/messageDeduplicator';
import { getRoomTopicManager } from '../utils/roomTopicManager';

/* 消息Store状态 */
interface MessageState {
  /* 当前房间消息列表 */
  messages: GroupMessage[];
  /* 是否加载中 */
  loading: boolean;
  /* 是否有更多历史消息 */
  hasMore: boolean;
  /* 错误信息 */
  error: string | null;
  /* 当前房间ID */
  currentRoomId: string | null;
  /* 流式响应状态映射（agentId → StreamingState） */
  streamingByAgent: Record<string, StreamingState>;
  /* 回复目标消息ID */
  replyToId: string | null;
  /* 搜索关键词 */
  searchKeyword: string;
  /* 搜索结果 */
  searchResults: GroupMessage[];

  /* 设置消息列表 */
  setMessages: (messages: GroupMessage[]) => void;
  /* 追加历史消息（加载更多） */
  prependMessages: (messages: GroupMessage[]) => void;
  /* 追加新消息 */
  appendMessage: (message: GroupMessage) => void;
  /* 更新消息 */
  updateMessage: (messageId: string, updates: Partial<GroupMessage>) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置是否有更多 */
  setHasMore: (hasMore: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 设置当前房间ID */
  setCurrentRoomId: (roomId: string | null) => void;
  /* 设置回复目标 */
  setReplyToId: (messageId: string | null) => void;
  /* 设置搜索关键词 */
  setSearchKeyword: (keyword: string) => void;
  /* 设置搜索结果 */
  setSearchResults: (results: GroupMessage[]) => void;
  /* 清空消息 */
  clearMessages: () => void;

  /* 处理流式增量更新 */
  handleStreamDelta: (roomId: string, agentId: string, payload: Record<string, unknown>) => void;
  /* 处理流式完成 */
  handleStreamFinal: (roomId: string, agentId: string, payload: Record<string, unknown>) => void;
  /* 处理流式中止 */
  handleStreamAborted: (roomId: string, agentId: string) => void;
  /* 处理流式错误 */
  handleStreamError: (roomId: string, agentId: string, payload: Record<string, unknown>) => void;
  /* 清除Agent流式状态 */
  clearStreamingState: (agentId: string) => void;
}

/* 初始流式状态 */
const initialStreamingState: StreamingState = {
  isStreaming: false,
  streamingMessageId: null,
  textBuffer: '',
  thinkingBuffer: '',
  activeTools: [],
  agentId: null,
};

/* 消息Store */
export const useMessageStore = create<MessageState>((set, get) => {
  /* 初始化流式渲染节流器（参照Botgroup.chat） */
  const streamingRenderer = getStreamingRenderer();
  /* 初始化消息去重器 */
  const deduplicator = getMessageDeduplicator();
  /* 初始化房间主题管理器 */
  const roomTopicManager = getRoomTopicManager();

  /* 设置节流器渲染回调：批量更新Store */
  streamingRenderer.setRenderCallback((batch) => {
    const state = get();
    if (!state.currentRoomId) return;
    /* 按Agent合并delta后更新streamingByAgent */
    const newStreamingByAgent = { ...state.streamingByAgent };
    for (const item of batch) {
      if (item.roomId !== state.currentRoomId) continue;
      const currentStreaming = newStreamingByAgent[item.agentId] ?? {
        ...initialStreamingState,
        isStreaming: true,
        agentId: item.agentId,
      };
      const updated = { ...currentStreaming, isStreaming: true };
      if (item.type === 'thinking') {
        updated.thinkingBuffer = currentStreaming.thinkingBuffer + item.delta;
      } else {
        updated.textBuffer = currentStreaming.textBuffer + item.delta;
      }
      newStreamingByAgent[item.agentId] = updated;
    }
    set({ streamingByAgent: newStreamingByAgent });
  });

  return {
  messages: [],
  loading: false,
  hasMore: false,
  error: null,
  currentRoomId: null,
  streamingByAgent: {},
  replyToId: null,
  searchKeyword: '',
  searchResults: [],

  setMessages: (messages) => set({ messages }),
  prependMessages: (messages) => set((state) => ({
    messages: [...messages, ...state.messages],
  })),
  appendMessage: (message) => {
    roomTopicManager.publish({
      roomId: message.roomId,
      type: 'message.created',
      source:
        message.senderType === GroupMessageSenderType.User ? 'user' : 'agent',
      payload: { message },
    });
    set((state) => ({ messages: [...state.messages, message] }));
  },
  updateMessage: (messageId, updates) => set((state) => {
    const existing = state.messages.find((m) => m.id === messageId);
    if (existing) {
      roomTopicManager.publish({
        roomId: existing.roomId,
        type: 'message.updated',
        source: 'system',
        payload: { messageId, updates },
      });
    }
    return {
      messages: state.messages.map((m) =>
        m.id === messageId ? { ...m, ...updates } : m,
      ),
    };
  }),
  setLoading: (loading) => set({ loading }),
  setHasMore: (hasMore) => set({ hasMore }),
  setError: (error) => set({ error }),
  setCurrentRoomId: (roomId) => set({ currentRoomId: roomId }),
  setReplyToId: (messageId) => set({ replyToId: messageId }),
  setSearchKeyword: (keyword) => set({ searchKeyword: keyword }),
  setSearchResults: (results) => set({ searchResults: results }),
  clearMessages: () => set({
    messages: [],
    hasMore: false,
    error: null,
    streamingByAgent: {},
    replyToId: null,
  }),

  /* 处理流式增量更新（集成节流器和去重器） */
  handleStreamDelta: (roomId, agentId, payload) => {
    const state = get();
    /* 只处理当前房间的流式事件 */
    if (state.currentRoomId !== roomId) return;
    /* 消息去重检查 */
    const eventId = String(payload.eventId || '');
    if (eventId && deduplicator.isDuplicate(eventId)) return;
    /* 解析增量内容 */
    const deltaType = String(payload.type || 'text');
    const deltaText = String(payload.text || '');
    roomTopicManager.publish({
      roomId,
      type: 'stream.delta',
      source: 'gateway',
      payload: {
        agentId,
        deltaType,
        text: deltaText,
        eventId: eventId || null,
      },
    });
    /* 工具调用和工具结果不走节流器，直接更新 */
    if (deltaType === 'tool_use') {
      const toolName = String(payload.toolName || 'unknown');
      const toolCallId = String(payload.toolCallId || '');
      const currentStreaming = state.streamingByAgent[agentId] ?? {
        ...initialStreamingState,
        isStreaming: true,
        agentId,
      };
      const existingTool = currentStreaming.activeTools.find((t) => t.id === toolCallId);
      if (!existingTool) {
        const newStreaming = {
          ...currentStreaming,
          isStreaming: true,
          activeTools: [
            ...currentStreaming.activeTools,
            { id: toolCallId, name: toolName, status: 'running' as const, summary: null },
          ],
        };
        set((s) => ({
          streamingByAgent: { ...s.streamingByAgent, [agentId]: newStreaming },
        }));
      }
      return;
    }
    if (deltaType === 'tool_result') {
      const toolCallId = String(payload.toolCallId || '');
      const toolOutput = String(payload.toolOutput || '');
      const currentStreaming = state.streamingByAgent[agentId];
      if (currentStreaming) {
        const newStreaming = {
          ...currentStreaming,
          activeTools: currentStreaming.activeTools.map((t) =>
            t.id === toolCallId ? { ...t, status: 'completed' as const, summary: toolOutput.slice(0, 100) } : t,
          ),
        };
        set((s) => ({
          streamingByAgent: { ...s.streamingByAgent, [agentId]: newStreaming },
        }));
      }
      return;
    }
    /* 文本和思考增量走节流器（参照Botgroup.chat的流式处理） */
    streamingRenderer.appendDelta(roomId, agentId, deltaText, deltaType, payload);
  },

  /* 处理流式完成（先flush节流器确保所有内容已渲染） */
  handleStreamFinal: (roomId, agentId, payload) => {
    const state = get();
    if (state.currentRoomId !== roomId) return;
    /* 先flush节流器，确保所有待渲染增量已处理 */
    streamingRenderer.flush();
    const streaming = state.streamingByAgent[agentId];
    if (!streaming) return;
    /* 构建最终消息内容块 */
    const contentBlocks: GroupContentBlock[] = [];
    /* 思考内容块 */
    if (streaming.thinkingBuffer) {
      contentBlocks.push({
        type: BlockType.Thinking,
        text: null,
        language: null,
        thinking: streaming.thinkingBuffer,
        toolName: null,
        toolCallId: null,
        toolInput: null,
        toolOutput: null,
        imageUrl: null,
        taskData: null,
        subTaskData: null,
      });
    }
    /* 文本内容块 */
    if (streaming.textBuffer) {
      contentBlocks.push({
        type: BlockType.Text,
        text: streaming.textBuffer,
        language: null,
        thinking: null,
        toolName: null,
        toolCallId: null,
        toolInput: null,
        toolOutput: null,
        imageUrl: null,
        taskData: null,
        subTaskData: null,
      });
    }
    /* 工具调用内容块 */
    for (const tool of streaming.activeTools) {
      contentBlocks.push({
        type: tool.status === 'error' ? BlockType.ToolResult : BlockType.ToolUse,
        text: null,
        language: null,
        thinking: null,
        toolName: tool.name,
        toolCallId: tool.id,
        toolInput: null,
        toolOutput: tool.summary,
        imageUrl: null,
        taskData: null,
        subTaskData: null,
      });
    }
    /* 解析payload中的额外内容 */
    const payloadContent = payload.content as GroupContentBlock[] | undefined;
    if (payloadContent && Array.isArray(payloadContent)) {
      contentBlocks.push(...payloadContent);
    }
    /* 更新或创建最终消息 */
    const runId = String(payload.runId || '');
    roomTopicManager.publish({
      roomId,
      type: 'stream.final',
      source: 'gateway',
      payload: {
        agentId,
        runId: runId || null,
        senderName: payload.senderName ? String(payload.senderName) : null,
        roleId: payload.roleId ? String(payload.roleId) : null,
      },
    });
    const existingMsg = state.messages.find(
      (m) => m.senderId === agentId && m.status === GroupMessageStatus.Streaming,
    );
    if (existingMsg) {
      set((s) => ({
        messages: s.messages.map((m) =>
          m.id === existingMsg.id
            ? { ...m, status: GroupMessageStatus.Completed, content: contentBlocks, runId }
            : m,
        ),
        streamingByAgent: {
          ...s.streamingByAgent,
          [agentId]: { ...initialStreamingState },
        },
      }));
    } else {
      /* 创建新的完成消息 */
      const finalMessage: GroupMessage = {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        roomId,
        senderType: GroupMessageSenderType.Agent,
        senderId: agentId,
        senderName: String(payload.senderName || agentId),
        senderAvatar: null,
        roleId: String(payload.roleId || null),
        status: GroupMessageStatus.Completed,
        content: contentBlocks,
        relatedTaskId: null,
        replyToId: null,
        createdAt: Date.now(),
        runId,
      };
      set((s) => ({
        messages: [...s.messages, finalMessage],
        streamingByAgent: {
          ...s.streamingByAgent,
          [agentId]: { ...initialStreamingState },
        },
      }));
    }
  },

  /* 处理流式中止 */
  handleStreamAborted: (roomId, agentId) => {
    const state = get();
    if (state.currentRoomId !== roomId) return;
    /* 将流式中的消息标记为中止 */
    set((s) => ({
      messages: s.messages.map((m) =>
        m.senderId === agentId && m.status === GroupMessageStatus.Streaming
          ? { ...m, status: GroupMessageStatus.Completed }
          : m,
      ),
      streamingByAgent: {
        ...s.streamingByAgent,
        [agentId]: { ...initialStreamingState },
      },
    }));
  },

  /* 处理流式错误 */
  handleStreamError: (roomId, agentId, payload) => {
    const state = get();
    if (state.currentRoomId !== roomId) return;
    const errorMessage = String(payload.error || '响应出错');
    roomTopicManager.publish({
      roomId,
      type: 'stream.error',
      source: 'gateway',
      payload: { agentId, error: errorMessage },
    });
    /* 将流式中的消息标记为失败 */
    set((s) => ({
      messages: s.messages.map((m) =>
        m.senderId === agentId && m.status === GroupMessageStatus.Streaming
          ? {
              ...m,
              status: GroupMessageStatus.Failed,
              content: [{
                type: BlockType.Text as GroupContentBlockType,
                text: `❌ ${errorMessage}`,
                language: null,
                thinking: null,
                toolName: null,
                toolCallId: null,
                toolInput: null,
                toolOutput: null,
                imageUrl: null,
                taskData: null,
                subTaskData: null,
              }],
            }
          : m,
      ),
      streamingByAgent: {
        ...s.streamingByAgent,
        [agentId]: { ...initialStreamingState },
      },
    }));
  },

  /* 清除Agent流式状态 */
  clearStreamingState: (agentId) => set((s) => ({
    streamingByAgent: {
      ...s.streamingByAgent,
      [agentId]: { ...initialStreamingState },
    },
  })),
  };
});
