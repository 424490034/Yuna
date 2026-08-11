import { useChatCompatStore } from '../../../../../../../features/openclaw/stores/chat-compat';

export function useTopicAwaitingApproval(_scopeKey: string): boolean {
  // info sending 从 compat store 派生（镜像自 useAcpChatSessionStore）
  const sending = useChatCompatStore((s) => s.sending);
  return sending;
}