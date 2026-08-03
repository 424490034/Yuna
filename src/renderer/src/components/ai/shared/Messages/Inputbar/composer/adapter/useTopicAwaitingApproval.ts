import { useChatStore } from '../../../../../../../features/openclaw/stores/chat';

export function useTopicAwaitingApproval(_scopeKey: string): boolean {
  const sending = useChatStore((s) => s.sending);
  return sending;
}