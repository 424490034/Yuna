import React, { createContext, useContext, useCallback, useMemo } from 'react';
import { useChatStore } from '../../../../../../features/openclaw/stores/chat';
import { useChatCompatStore } from '../../../../../../features/openclaw/stores/chat-compat';
import type { CherryMessagePart } from './variants/chat/messageEditingDraft';

// info 编辑消息选项
export interface ChatWriteEditOptions {
  // info 推理强度
  reasoningEffort?: string;
  // info 快速模式
  fastMode?: boolean;
}

// info 聊天写入上下文值
interface ChatWriteContextValue {
  // info 暂停当前生成
  pause: () => void;
  // info 开始新上下文
  startNewContext: () => Promise<void>;
  // info 是否可开始新上下文
  canStartNewContext?: boolean;
  // info 编辑已发送消息（assistant 回复编辑保存）
  editMessage: (messageId: string, parts: CherryMessagePart[]) => Promise<void>;
  // info 编辑用户消息后分支重发
  forkAndResend: (
    messageId: string,
    parts: CherryMessagePart[],
    options?: ChatWriteEditOptions,
  ) => Promise<void>;
}

// info ChatWrite Provider Props
export interface ChatWriteProviderProps {
  // info 子组件
  children: React.ReactNode;
  // info 注入的编辑消息实现（SWR/SSE 场景由上层提供，未注入时回退文本发送）
  editMessage?: (
    messageId: string,
    parts: CherryMessagePart[],
  ) => Promise<void>;
  // info 注入的分支重发实现（SWR/SSE 场景由上层提供，未注入时回退文本发送）
  forkAndResend?: (
    messageId: string,
    parts: CherryMessagePart[],
    options?: ChatWriteEditOptions,
  ) => Promise<void>;
}

const ChatWriteCtx = createContext<ChatWriteContextValue | null>(null);

// info 回退实现：从 parts 提取文本并发送（无编辑/重发能力时保证消息不丢失）
function extractTextFromParts(parts: readonly CherryMessagePart[]): string {
  const textPart = parts.find(
    (part) => part.type === 'text' && part.text,
  );
  return textPart?.type === 'text' ? textPart.text : '';
}

export function ChatWriteProvider({
  children,
  editMessage: injectedEditMessage,
  forkAndResend: injectedForkAndResend,
}: ChatWriteProviderProps) {
  // info abortRun/sendMessage 走 compat store（委托 useAcpChatSessionStore）
  const abortRun = useChatCompatStore((s) => s.abortRun);
  // info newSession 仍在会话目录 store（v0.5.3 核心）
  const newSession = useChatStore((s) => s.newSession);
  const sendMessage = useChatCompatStore((s) => s.sendMessage);

  const pause = useCallback(() => {
    abortRun();
  }, [abortRun]);

  const startNewContext = useCallback(async () => {
    newSession();
  }, [newSession]);

  // info 编辑消息：优先使用注入实现（SWR patch），否则回退占位（无后端编辑能力）
  const editMessage = useCallback(
    async (messageId: string, parts: CherryMessagePart[]) => {
      if (injectedEditMessage) {
        await injectedEditMessage(messageId, parts);
        return;
      }
      // info 回退：无注入实现时仅记录，避免静默丢消息
      console.warn(
        '[ChatWriteContext] editMessage 未注入实现，消息未修改:',
        messageId,
      );
    },
    [injectedEditMessage],
  );

  // info 分支重发：优先使用注入实现（createSibling + SSE），否则回退文本发送
  const forkAndResend = useCallback(
    async (
      messageId: string,
      parts: CherryMessagePart[],
      _options?: ChatWriteEditOptions,
    ) => {
      if (injectedForkAndResend) {
        await injectedForkAndResend(messageId, parts, _options);
        return;
      }
      // info 回退：提取文本重新发送（保持原有行为，附件由上层注入实现补全）
      const text = extractTextFromParts(parts);
      if (text) {
        await sendMessage({ text });
      }
    },
    [injectedForkAndResend, sendMessage],
  );

  const value = useMemo(
    () => ({
      pause,
      startNewContext,
      editMessage,
      forkAndResend,
    }),
    [pause, startNewContext, editMessage, forkAndResend],
  );

  return <ChatWriteCtx.Provider value={value}>{children}</ChatWriteCtx.Provider>;
}

export function useChatWrite(): ChatWriteContextValue {
  const ctx = useContext(ChatWriteCtx);
  if (!ctx) throw new Error('useChatWrite must be used within ChatWriteProvider');
  return ctx;
}
