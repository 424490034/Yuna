// info Agent Session 会话同步 Hook
// info 封装 Agent 会话的预加载、开始轮次、发送消息、关闭会话等同步操作
// info 数据源为 apis/aiRuntime/agentSession.ts 的 AgentSession API hooks

import { useState, useCallback } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import type { AgentSessionSendMessageRequest } from '../../../../apis/aiRuntime/agentSession';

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

// info AgentSession API 操作函数集合（由 apis/aiRuntime/agentSession hooks 提供）
export interface AgentSessionSyncApi {
  // info 预加载会话
  prewarmAgentSession: (agentId: string, topicId: string) => Promise<{ data: { sessionId: string } }>;
  // info 关闭预热
  closeAgentSessionWarm: (sessionId: string) => Promise<{ data: { ok: boolean } }>;
  // info 开始对话轮次
  beginAgentSessionTurn: (sessionId: string) => Promise<{ data: { turnId: string } }>;
  // info 发送消息
  sendAgentSessionMessage: (data: AgentSessionSendMessageRequest) => Promise<{ data: { messageId: string; sessionId: string; status: string } }>;
  // info 关闭会话
  closeAgentSession: (sessionId: string) => Promise<{ data: { ok: boolean } }>;
}

// info 空操作 API（默认值，调用方需注入真实实现）
const emptyApi: AgentSessionSyncApi = {
  prewarmAgentSession: async () => ({ data: { sessionId: '' } }),
  closeAgentSessionWarm: async () => ({ data: { ok: true } }),
  beginAgentSessionTurn: async () => ({ data: { turnId: '' } }),
  sendAgentSessionMessage: async () => ({ data: { messageId: '', sessionId: '', status: '' } }),
  closeAgentSession: async () => ({ data: { ok: true } }),
};

export function useAgentSessionSync(api: AgentSessionSyncApi = emptyApi) {
  // info 会话状态
  const [session, setSession] = useState<SessionState>({
    sessionId: null,
    status: 'idle',
    turnId: null,
    messages: [],
  });

  // info 预加载操作
  const prewarmOp = useSyncOperation<{ sessionId: string }>();
  // info 发送消息操作
  const sendOp = useSyncOperation<{ messageId: string; sessionId: string; status: string }>();
  // info 关闭会话操作
  const closeOp = useSyncOperation<{ ok: boolean }>();

  // info 预加载会话
  const prewarm = useCallback(
    async (agentId: string, topicId: string) => {
      setSession((prev) => ({ ...prev, status: 'prewarming' }));

      const result = await prewarmOp.execute(async () => {
        const response = await api.prewarmAgentSession(agentId, topicId);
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
    [api, prewarmOp],
  );

  // info 开始对话轮次
  const beginTurn = useCallback(async () => {
    if (!session.sessionId) return null;

    const result = await prewarmOp.execute(async () => {
      const response = await api.beginAgentSessionTurn(session.sessionId!);
      const turnId = response.data.turnId;
      setSession((prev) => ({ ...prev, turnId, status: 'active' }));
      return { sessionId: session.sessionId!, status: 'active', prewarmed: true };
    });
    return result;
  }, [api, prewarmOp, session.sessionId]);

  // info 发送消息
  const sendMessage = useCallback(
    async (data: AgentSessionSendMessageRequest) => {
      const result = await sendOp.execute(async () => {
        const response = await api.sendAgentSessionMessage(data);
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
    [api, sendOp],
  );

  // info 关闭会话
  const closeSession = useCallback(async () => {
    if (!session.sessionId) return null;

    setSession((prev) => ({ ...prev, status: 'closing' }));

    const result = await closeOp.execute(async () => {
      const response = await api.closeAgentSession(session.sessionId!);
      setSession({
        sessionId: null,
        status: 'closed',
        turnId: null,
        messages: [],
      });
      return response.data;
    });
    return result;
  }, [api, closeOp, session.sessionId]);

  // info 关闭预热
  const closeWarm = useCallback(async () => {
    if (!session.sessionId) return null;

    const result = await closeOp.execute(async () => {
      await api.closeAgentSessionWarm(session.sessionId!);
      setSession({
        sessionId: null,
        status: 'idle',
        turnId: null,
        messages: [],
      });
      return { ok: true };
    });
    return result;
  }, [api, closeOp, session.sessionId]);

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
