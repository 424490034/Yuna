// info 统一流发送状态 store（per topicId）
// info canSteer/dock 状态源：AI SDK 统一流体系（useChatWithHistory）的发送状态镜像，
// info 与 ACP compat store（openclaw 体系）并行，由 useTopicStreamStatus 两源合并消费

import { create } from 'zustand';

// info 统一流发送状态
export interface UnifiedStreamSendingState {
  // info topicId → 是否发送中
  sendingByTopic: Record<string, boolean>;
  // info 设置指定 topic 的发送状态
  setSending: (topicId: string, sending: boolean) => void;
  // info 回收指定 topic 的状态键（会话删除时调用，防键无限累积）
  clearTopic: (topicId: string) => void;
  // info 回收指定前缀的全部状态键（<featureType>:<conversationId>，清空会话时调用）
  clearByPrefix: (prefix: string) => void;
}

// info 全局单例 store（进程内共享，多 Chat 实例共用）
export const useUnifiedStreamSendingStore = create<UnifiedStreamSendingState>(
  (set) => ({
    sendingByTopic: {},
    setSending: (topicId, sending) =>
      set((state) => ({
        sendingByTopic: { ...state.sendingByTopic, [topicId]: sending },
      })),
    clearTopic: (topicId) =>
      set((state) => {
        if (!(topicId in state.sendingByTopic)) return state;
        const next = { ...state.sendingByTopic };
        delete next[topicId];
        return { sendingByTopic: next };
      }),
    clearByPrefix: (prefix) =>
      set((state) => {
        const matched = Object.keys(state.sendingByTopic).filter((key) =>
          key.startsWith(prefix),
        );
        if (matched.length === 0) return state;
        const next = { ...state.sendingByTopic };
        for (const key of matched) {
          delete next[key];
        }
        return { sendingByTopic: next };
      }),
  }),
);
