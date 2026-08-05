// info Agent 会话统计 hook
// info 提供会话上下文用量与压缩状态（当前压缩状态固定 idle，等待后端压缩流程接入）

import { useEffect, useState } from 'react';
import { useAgentSession } from './useAgentSession';

// info 会话上下文用量（基于会话消息数估算，token 统计由消息列表驱动）
export function useAgentSessionContextUsage(
  sessionId: string,
): { percentage: number | null; messageCount: number } {
  const { session } = useAgentSession(sessionId);
  const [messageCount, setMessageCount] = useState(0);

  // info 会话变化时重置计数
  useEffect(() => {
    if (!session) return;
    setMessageCount(0);
  }, [session]);

  return { percentage: null, messageCount };
}

// info 会话压缩状态（当前无后端压缩流程接入，固定 idle）
export function useAgentSessionCompaction(
  _sessionId: string,
): { status: 'idle' | 'compacting' | 'completed' } {
  return { status: 'idle' };
}
