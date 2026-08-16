import { useState, useCallback } from 'react';
import { useChatCompatStore } from '../../../../../../../features/openclaw/stores/chat-compat';

/**
 * 获取指定话题的流式发送状态。
 *
 * sending 镜像自 ACP 会话（全局唯一活跃会话，与 scopeKey 语义一致）；
 * seen 状态按 scopeKey 独立维护，话题切换后不会串用上一话题的"已读"标记。
 */
export function useTopicStreamStatus(scopeKey: string): {
  isPending: boolean;
  isFulfilled: boolean;
  markSeen: () => void;
} {
  // info sending 从 compat store 派生（镜像自 useAcpChatSessionStore）
  const sending = useChatCompatStore((s) => s.sending);
  // info 按 scopeKey 独立记录"已消费完成状态"，避免多话题共享 seen
  const [seenByScope, setSeenByScope] = useState<Record<string, boolean>>({});
  const seen = seenByScope[scopeKey] ?? false;
  const markSeen = useCallback(() => {
    setSeenByScope((prev) =>
      prev[scopeKey] ? prev : { ...prev, [scopeKey]: true },
    );
  }, [scopeKey]);
  const isFulfilled = !sending && seen;
  return { isPending: sending, isFulfilled, markSeen };
}
