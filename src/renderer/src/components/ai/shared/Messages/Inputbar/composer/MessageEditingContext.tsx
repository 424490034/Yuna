import React, { createContext, useContext, useState, useCallback, useMemo, useRef } from 'react';

/* eslint-disable @typescript-eslint/no-explicit-any */

interface EditingMessage {
  message: {
    id: string;
    topicId: string;
    role: string;
  };
  parts: any[];
  editingSessionId: number;
  lockedMentionedModels?: any[];
}

interface MessageEditingContextValue {
  editingMessage: EditingMessage | null;
  startEditing: (message: { id: string; topicId: string; role: string }, parts: any[], lockedModels?: any[]) => void;
  cancelEditing: () => void;
  stopEditing: () => void;
}

const MessageEditingCtx = createContext<MessageEditingContextValue | null>(null);

export function MessageEditingProvider({ children }: { children: React.ReactNode }) {
  const [editingMessage, setEditingMessage] = useState<EditingMessage | null>(null);
  const sessionIdRef = useRef(0);

  const startEditing = useCallback(
    (message: { id: string; topicId: string; role: string }, parts: any[], lockedModels?: any[]) => {
      sessionIdRef.current += 1;
      setEditingMessage({
        message: {
          id: message.id,
          topicId: message.topicId ?? '',
          role: message.role ?? 'user',
        },
        parts,
        editingSessionId: sessionIdRef.current,
        lockedMentionedModels: lockedModels,
      });
    },
    [],
  );

  const cancelEditing = useCallback(() => setEditingMessage(null), []);
  const stopEditing = useCallback(() => setEditingMessage(null), []);

  const value = useMemo(
    () => ({ editingMessage, startEditing, cancelEditing, stopEditing }),
    [editingMessage, startEditing, cancelEditing, stopEditing],
  );

  return <MessageEditingCtx.Provider value={value}>{children}</MessageEditingCtx.Provider>;
}

export function useMessageEditing(): MessageEditingContextValue {
  const ctx = useContext(MessageEditingCtx);
  if (!ctx) throw new Error('useMessageEditing must be used within MessageEditingProvider');
  return ctx;
}