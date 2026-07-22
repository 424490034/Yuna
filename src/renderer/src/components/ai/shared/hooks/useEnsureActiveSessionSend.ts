// info useEnsureActiveSessionSend — 统一首问自动建会 + 发送包装
// info 所有 Feature（terminal/edge/desktop/wallpaper/app）共用此 hook，避免各自重复实现
// info 职责：ensureActiveSession 懒创建会话 → 同步 activeSessionIdRef → 调用 chat.sendMessage

import { useCallback, useRef } from 'react';
import type { UseAiChatResult } from './useAiChat';
import type { UseConversationSessions } from './useConversationSessions';
import type { FileUIPart } from '../Messages/Inputbar/types';

// info 入参
export interface UseEnsureActiveSessionSendParams {
  // info useAiChat 返回的对话实例
  chat: UseAiChatResult;
  // info 会话管理器（提供 ensureActiveSession 懒创建）
  conversationSessions: UseConversationSessions;
  // info 活跃会话 ID 的 ref（供 buildParams 闭包读取最新会话 ID）
  activeSessionIdRef: React.MutableRefObject<string>;
}

// info 返回值
export interface UseEnsureActiveSessionSendResult {
  // info 包装后的发送函数（首问自动建会，同步 ref 后发送）
  handleSendMessage: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
    capabilities?: Record<string, unknown>,
  ) => Promise<void>;
}

// info 统一首问自动建会 + 发送包装 hook
// info 用法：const { handleSendMessage } = useEnsureActiveSessionSend({ chat, conversationSessions, activeSessionIdRef });
export function useEnsureActiveSessionSend(
  params: UseEnsureActiveSessionSendParams,
): UseEnsureActiveSessionSendResult {
  const { chat, conversationSessions, activeSessionIdRef } = params;

  // info 用 ref 持有 chat 和 conversationSessions 最新引用，供 handleSendMessage 闭包读取（避免陈旧值）
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const conversationSessionsRef = useRef(conversationSessions);
  conversationSessionsRef.current = conversationSessions;

  // info 包装发送：首问自动建会（ensureActiveSession 懒创建），同步 ref 后发送
  const handleSendMessage = useCallback(
    async (message: string, modelId?: string, files?: FileUIPart[], capabilities?: Record<string, unknown>) => {
      // info 取消息前 20 个字作为会话初始标题（替换后端默认的 "新会话"）
      const initialTitle = message.replace(/\n/g, ' ').trim().slice(0, 20);
      // info 确保有活跃会话（无会话时懒创建，避免首问无会话写入 'default' 污染 DB）
      const id = await conversationSessionsRef.current.ensureActiveSession(initialTitle);
      // info 同步 storeKey 到 useAiChat 内部 ref，使本轮 sendMessage 写入正确的内存槽位
      chatRef.current.setActiveSessionKey(id);
      // info 同步 ref，确保 buildParams 在本轮发送中取到最新会话 ID
      activeSessionIdRef.current = id;
      chatRef.current.sendMessage(message, modelId, files, capabilities);
    },
    [activeSessionIdRef],
  );

  return { handleSendMessage };
}
