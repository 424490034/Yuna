import { useState, useCallback } from 'react';
import { useChatStore } from '../../../../../../../features/openclaw/stores/chat';

export function useTopicStreamStatus(_scopeKey: string): { isPending: boolean; isFulfilled: boolean; markSeen: () => void } {
  const sending = useChatStore((s) => s.sending);
  const [seen, setSeen] = useState(false);
  const markSeen = useCallback(() => setSeen(true), []);
  const isFulfilled = !sending && seen;
  return { isPending: sending, isFulfilled, markSeen };
}