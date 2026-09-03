import { useState, useCallback } from 'react';
import { useChatCompatStore } from '../../../../../../../features/openclaw/stores/chat-compat';
import { useUnifiedStreamSendingStore } from '../../../../stores/unifiedStreamSending';

/**
 * 获取指定话题的流式发送状态。
 *
 * sending 两源合并：ACP 镜像（openclaw 体系，全局唯一活跃会话）与统一流体系
 * （unifiedStreamSending store，per topicId）；scopeKey 独立维护"已读"标记，
 * 话题切换后不会串用上一话题的"已读"标记。
 */
export function useTopicStreamStatus(scopeKey: string): {
  isPending: boolean;
  isFulfilled: boolean;
  markSeen: () => void;
} {
  // info ACP 源：镜像自 useAcpChatSessionStore（openclaw 体系）
  const acpSending = useChatCompatStore((s) => s.sending);
  // info 统一流源：unifiedStreamSending store（AI SDK 体系，per topicId）
  const unifiedSending = useUnifiedStreamSendingStore(
    (s) => s.sendingByTopic[scopeKey] ?? false,
  );
  // info 两源 OR 合并
  const isPending = acpSending || unifiedSending;
  // info 按 scopeKey 独立记录"已消费完成状态"，避免多话题共享 seen
  const [seenByScope, setSeenByScope] = useState<Record<string, boolean>>({});
  const seen = seenByScope[scopeKey] ?? false;
  const markSeen = useCallback(() => {
    setSeenByScope((prev) =>
      prev[scopeKey] ? prev : { ...prev, [scopeKey]: true },
    );
  }, [scopeKey]);
  const isFulfilled = !isPending && seen;
  return { isPending, isFulfilled, markSeen };
}
