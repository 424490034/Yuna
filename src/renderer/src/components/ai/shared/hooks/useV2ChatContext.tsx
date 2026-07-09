// info useV2ChatContext — 写入操作 Context + Provider
// info 为子组件提供统一的 regenerate / delete / edit / fork / refresh 等写入操作接口

import React, { createContext, useCallback, useContext, useMemo } from 'react';
import type { YuanUIMessage } from '../types/message';
import type { YuanMessagePart } from '../types/parts';

// info V2 写入操作覆盖接口
export interface V2ChatOverrides {
  // info 重生成消息（默认最后一条助手消息）
  regenerate: (messageId?: string) => Promise<void>;
  // info 重新发送消息
  resend: (messageId?: string) => Promise<void>;
  // info 删除消息
  deleteMessage: (id: string) => Promise<void>;
  // info 暂停当前流
  pause: () => void;
  // info 编辑消息 parts
  editMessage: (messageId: string, editedParts: YuanMessagePart[]) => Promise<void>;
  // info 刷新消息列表
  refresh: () => Promise<YuanUIMessage[]>;
  // info 清空话题消息
  clearTopicMessages: () => Promise<void>;
}

// info 创建 Context（默认 null，未提供 Provider 时使用）
const ChatOverridesContext = createContext<V2ChatOverrides | null>(null);

// info 获取写入操作
export function useV2Chat(): V2ChatOverrides | null {
  return useContext(ChatOverridesContext);
}

// info ChatOverridesProvider Props
interface ChatOverridesProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info 消息列表（用于删除/编辑时的本地更新）
  uiMessages: YuanUIMessage[];
  // info 设置消息列表
  setMessages: (messages: YuanUIMessage[] | ((prev: YuanUIMessage[]) => YuanUIMessage[])) => void;
  // info 重生成回调
  onRegenerate: (messageId?: string) => Promise<void>;
  // info 停止回调
  onStop: () => Promise<void>;
  // info 刷新回调
  onRefresh: () => Promise<YuanUIMessage[]>;
  // info 删除回调
  onDeleteMessage?: (id: string) => Promise<void>;
  // info 编辑回调
  onEditMessage?: (messageId: string, editedParts: YuanMessagePart[]) => Promise<void>;
  // info 清空回调
  onClearTopicMessages?: () => Promise<void>;
}

/**
 * ChatOverridesProvider — 为子组件提供统一的写入操作 Context。
 *
 * 包装了 regenerate / resend / deleteMessage / pause / editMessage /
 * refresh / clearTopicMessages 等写入操作，通过 Context 传递给
 * Messages 组件树内的任意子组件使用。
 */
export const ChatOverridesProvider: React.FC<ChatOverridesProviderProps> = ({
  children,
  uiMessages: _uiMessages,
  setMessages,
  onRegenerate,
  onStop,
  onRefresh,
  onDeleteMessage,
  onEditMessage,
  onClearTopicMessages,
}) => {
  // info 重生成
  const regenerate = useCallback(
    async (messageId?: string) => {
      await onRegenerate(messageId);
    },
    [onRegenerate],
  );

  // info 重新发送（与 regenerate 行为一致）
  const resend = useCallback(
    async (messageId?: string) => {
      await onRegenerate(messageId);
    },
    [onRegenerate],
  );

  // info 删除消息
  const deleteMessage = useCallback(
    async (id: string) => {
      // info 乐观更新：先从本地移除
      setMessages((prev) => prev.filter((m) => m.id !== id));

      try {
        // info 调用外部删除回调
        if (onDeleteMessage) {
          await onDeleteMessage(id);
        }
      } catch {
        // info 回滚：重新刷新消息列表
        const refreshed = await onRefresh();
        setMessages(refreshed);
        throw new Error(`删除消息失败: ${id}`);
      }
    },
    [onDeleteMessage, onRefresh, setMessages],
  );

  // info 编辑消息
  const editMessage = useCallback(
    async (messageId: string, editedParts: YuanMessagePart[]) => {
      // info 乐观更新
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                parts: editedParts,
                content: editedParts
                  .filter((p) => p.type === 'text')
                  .map((p) => (p as { text: string }).text)
                  .join(''),
                metadata: { ...m.metadata, updatedAt: new Date().toISOString() },
              }
            : m,
        ),
      );

      try {
        if (onEditMessage) {
          await onEditMessage(messageId, editedParts);
        }
      } catch {
        const refreshed = await onRefresh();
        setMessages(refreshed);
        throw new Error(`编辑消息失败: ${messageId}`);
      }
    },
    [onEditMessage, onRefresh, setMessages],
  );

  // info 清空话题消息
  const clearTopicMessages = useCallback(async () => {
    try {
      if (onClearTopicMessages) {
        await onClearTopicMessages();
      }
      setMessages([]);
    } catch {
      throw new Error('清空消息失败');
    }
  }, [onClearTopicMessages, setMessages]);

  // info 构建 overrides 对象
  const overrides = useMemo<V2ChatOverrides>(
    () => ({
      regenerate,
      resend,
      deleteMessage,
      pause: onStop,
      editMessage,
      refresh: onRefresh,
      clearTopicMessages,
    }),
    [regenerate, resend, deleteMessage, onStop, editMessage, onRefresh, clearTopicMessages],
  );

  return (
    <ChatOverridesContext.Provider value={overrides}>
      {children}
    </ChatOverridesContext.Provider>
  );
};
