// info Agent Session 会话同步 Hook
// info 封装 Agent 会话的预加载、开始轮次、发送消息、关闭会话等同步操作

import { useState, useCallback } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import type { SyncApiClient, AgentSessionPrewarmResponse, AgentSessionCloseResponse, AgentSessionSendMessageRequest, AgentSessionSendMessageResponse } from './apiClient';

// info 会话状态
interface SessionState {
  // info 会话 ID
  sessionId: string | null;
  // info 会话状态
  status: 'idle' | 'prewarming' | 'ready' | 'active' | 'closing' | 'closed';
  // info 当前轮次 ID
  turnId: string | null;
  // info 消息历史
  messages: Array<{ messageId: string; role: string; content: string }>;
}

export function useAgentSessionSync(client: SyncApiClient) {
  // info 会话状态
  const [session, setSession] = useState<SessionState>({
    sessionId: null,
    status: 'idle',
    turnId: null,
    messages: [],
  });

  // info 预加载操作
  const prewarmOp = useSyncOperation<AgentSessionPrewarmResponse>();
  // info 发送消息操作
  const sendOp = useSyncOperation<AgentSessionSendMessageResponse>();
  // info 关闭会话操作
  const closeOp = useSyncOperation<AgentSessionCloseResponse>();

  // info 预加载会话
  const prewarm = useCallback(
    async (agentId: string, topicId: string) => {
      setSession((prev) => ({ ...prev, status: 'prewarming' }));

      const result = await prewarmOp.execute(async () => {
        const response = await client.prewarmAgentSession(agentId, topicId);
        const data = response.data;
        setSession({
          sessionId: data.sessionId,
          status: 'ready',
          turnId: null,
          messages: [],
        });
        return data;
      });
      return result;
    },
    [client, prewarmOp],
  );

  // info 开始对话轮次
  const beginTurn = useCallback(async () => {
    if (!session.sessionId) return null;

    const result = await prewarmOp.execute(async () => {
      const response = await client.beginAgentSessionTurn(session.sessionId!);
      const turnId = response.data.turnId;
      setSession((prev) => ({ ...prev, turnId, status: 'active' }));
      return { sessionId: session.sessionId!, status: 'active', prewarmed: true };
    });
    return result;
  }, [client, prewarmOp, session.sessionId]);

  // info 发送消息
  const sendMessage = useCallback(
    async (data: AgentSessionSendMessageRequest) => {
      const result = await sendOp.execute(async () => {
        const response = await client.sendAgentSessionMessage(data);
        const msgData = response.data;
        setSession((prev) => ({
          ...prev,
          messages: [
            ...prev.messages,
            {
              messageId: msgData.messageId,
              role: 'user',
              content: data.message,
            },
          ],
        }));
        return msgData;
      });
      return result;
    },
    [client, sendOp],
  );

  // info 关闭会话
  const closeSession = useCallback(async () => {
    if (!session.sessionId) return null;

    setSession((prev) => ({ ...prev, status: 'closing' }));

    const result = await closeOp.execute(async () => {
      const response = await client.closeAgentSession(session.sessionId!);
      setSession({
        sessionId: null,
        status: 'closed',
        turnId: null,
        messages: [],
      });
      return response.data;
    });
    return result;
  }, [client, closeOp, session.sessionId]);

  // info 关闭预热
  const closeWarm = useCallback(async () => {
    if (!session.sessionId) return null;

    const result = await closeOp.execute(async () => {
      await client.closeAgentSessionWarm(session.sessionId!);
      setSession({
        sessionId: null,
        status: 'idle',
        turnId: null,
        messages: [],
      });
      return { sessionId: session.sessionId!, closed: true };
    });
    return result;
  }, [client, closeOp, session.sessionId]);

  // info 带重试的预加载
  const { executeWithRetry } = useRetry();

  return {
    session,
    prewarm,
    beginTurn,
    sendMessage,
    closeSession,
    closeWarm,
    retry: (agentId: string, topicId: string) => executeWithRetry(() => prewarm(agentId, topicId), { maxRetries: 2 }),
    isLoading: prewarmOp.state === 'loading',
    isSending: sendOp.state === 'loading',
    isClosing: closeOp.state === 'loading',
    error: prewarmOp.error?.message || sendOp.error?.message || closeOp.error?.message || null,
  };
}