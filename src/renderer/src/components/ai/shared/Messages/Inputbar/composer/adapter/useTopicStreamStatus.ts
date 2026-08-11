import { useState, useCallback } from 'react';
import { useChatCompatStore } from '../../../../../../../features/openclaw/stores/chat-compat';

export function useTopicStreamStatus(_scopeKey: string): { isPending: boolean; isFulfilled: boolean; markSeen: () => void } {
  // info sending 从 compat store 派生（镜像自 useAcpChatSessionStore）
  const sending = useChatCompatStore((s) => s.sending);
  const [seen, setSeen] = useState(false);
  const markSeen = useCallback(() => setSeen(true), []);
  const isFulfilled = !sending && seen;
  return { isPending: sending, isFulfilled, markSeen };
}