import React, { createContext, useContext, useCallback, useMemo } from 'react';
import { useChatStore } from '../../../../../../features/openclaw/stores/chat';

/* eslint-disable @typescript-eslint/no-explicit-any */

interface ChatWriteContextValue {
  pause: () => void;
  startNewContext: () => Promise<void>;
  canStartNewContext?: boolean;
  editMessage: (messageId: string, parts: any[]) => Promise<void>;
  forkAndResend: (messageId: string, parts: any[], options?: { reasoningEffort?: string; fastMode?: boolean }) => Promise<void>;
}

const ChatWriteCtx = createContext<ChatWriteContextValue | null>(null);

export function ChatWriteProvider({ children }: { children: React.ReactNode }) {
  const abortRun = useChatStore((s) => s.abortRun);
  const newSession = useChatStore((s) => s.newSession);
  const sendMessage = useChatStore((s) => s.sendMessage);

  const pause = useCallback(() => {
    abortRun();
  }, [abortRun]);

  const startNewContext = useCallback(async () => {
    newSession();
  }, [newSession]);

  const editMessage = useCallback(async (_messageId: string, _parts: any[]) => {
    // Placeholder — will be wired to useChatStore message replacement
  }, []);

  const forkAndResend = useCallback(
    async (_messageId: string, parts: any[], _options?: { reasoningEffort?: string; fastMode?: boolean }) => {
      const text = (parts.find((p: any) => p.type === 'text') as { text?: string } | undefined)?.text ?? '';
      await sendMessage({ text });
    },
    [sendMessage],
  );

  const value = useMemo(
    () => ({ pause, startNewContext, editMessage, forkAndResend }),
    [pause, startNewContext, editMessage, forkAndResend],
  );

  return <ChatWriteCtx.Provider value={value}>{children}</ChatWriteCtx.Provider>;
}

export function useChatWrite(): ChatWriteContextValue {
  const ctx = useContext(ChatWriteCtx);
  if (!ctx) throw new Error('useChatWrite must be used within ChatWriteProvider');
  return ctx;
}