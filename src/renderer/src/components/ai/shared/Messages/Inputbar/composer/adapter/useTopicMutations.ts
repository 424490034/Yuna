import { useCallback } from 'react';
import { useChatStore } from '../../../../../../../features/openclaw/stores/chat';

export function useTopicMutations() {
  const renameSession = useChatStore((s) => s.renameSession);

  const updateTopic = useCallback((topicId: string, _updates: Record<string, unknown>) => {
    renameSession(topicId, '');
  }, [renameSession]);

  return { updateTopic };
}
