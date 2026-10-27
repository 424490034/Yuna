// info useAgentChatSource — 把 Agent Session 真实对话装配为 yuna 面板数据源
// info 历史来自 agent-session:<sessionId> 线性链，实时消息来自独立 Chat 实例
// info 思考/工具/附件/Token 用量与审批、失败重试一并透传给面板
import { useCallback, useMemo } from 'react';
import { useChatWithHistory } from '../../../../../components/ai/shared/hooks/useChatWithHistory';
import { useTopicMessages } from '../../../../../components/ai/shared/hooks/useTopicMessages';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { getServePort } from '../../../../../../setupAxios';
import { projectLegacyMessages } from '../../../yunaPanel/messageMapping';
import type {
  YunaPanelChatMessage,
  YunaPanelChatSource,
} from '../../../yunaPanel/types';
import { mergePanelMessages, projectHistoryMessages } from '../utils/panelSource';
import type {
  AgentChatSourceParams,
  AgentChatSourceResult,
} from '../types/agentChat';

// info 组装 Agent 会话的 yuna 面板数据源
export function useAgentChatSource(
  params: AgentChatSourceParams,
): AgentChatSourceResult {
  const { sessionId, agentId, agentType } = params;

  // info 当前会话的独立 Chat 实例（chatId 用 sessionId 隔离）
  const chat = useChatWithHistory(sessionId ?? '');

  // info 历史加载端点：agent-session 线性链经 sessions/get 分流
  const messagesEndpoint = useMemo<string>(
    () => `http://localhost:${getServePort()}/api${NodeIPCServerUrl.EdgeAISessionsGet}`,
    [],
  );

  // info 历史加载主题：agent-session:<sessionId>（与传输层写入侧同一前缀约定）
  const historyTopic = useMemo<string>(
    () => (sessionId ? `agent-session:${sessionId}` : ''),
    [sessionId],
  );

  // info 持久化历史消息（无会话时跳过请求）
  const topicMessages = useTopicMessages(
    historyTopic,
    messagesEndpoint,
    !sessionId,
  );

  // info 历史消息投影（保留思考/工具/附件/用量）
  const historyMessages = useMemo<YunaPanelChatMessage[]>(
    () => projectHistoryMessages(topicMessages.uiMessages),
    [topicMessages.uiMessages],
  );

  // info 本次会话内存消息投影（保留思考与工具过程）
  const liveMessages = useMemo<YunaPanelChatMessage[]>(
    () => chat.messages.map((message) => ({ ...message })),
    [chat.messages],
  );

  // info 面板消息 = 历史 + 内存（去重合并后过滤尾部空 assistant）
  const messages = useMemo<YunaPanelChatMessage[]>(
    () =>
      projectLegacyMessages(mergePanelMessages(historyMessages, liveMessages)),
    [historyMessages, liveMessages],
  );

  // info 流式状态（提交中或输出中）
  const isStreaming =
    chat.status === 'submitted' || chat.status === 'streaming';

  // info 拆出稳定回调，避免依赖整个 chat 对象
  const rawSendMessage = chat.sendMessage;
  const rawRegenerateFrom = chat.regenerateFrom;
  const rawSetMessages = chat.setMessages;
  const rawStop = chat.stop;

  // info 发送请求体扩展：agentSessionParams 决定传输主题 agent-session:<id>
  const sendExtraBody = useMemo<Record<string, unknown>>(
    () => ({
      agentSessionParams: {
        agentId,
        agentType,
        sessionId: sessionId ?? '',
      },
    }),
    [agentId, agentType, sessionId],
  );

  // info 发送入口：空会话拒绝发送，避免消息错挂；模型 id 透传到真实发送体
  const sendMessage = useCallback(
    (text: string, modelId?: string): void => {
      if (!sessionId) {
        return;
      }
      rawSendMessage(text, {
        ...(modelId ? { modelId } : {}),
        extraBody: sendExtraBody,
      });
    },
    [rawSendMessage, sendExtraBody, sessionId],
  );

  // info 中止当前生成
  const stopGeneration = useCallback(() => {
    rawStop();
  }, [rawStop]);

  // info 当前内存中已存在的消息 ID（重生成需本地锚点）
  const liveMessageIds = useMemo<Set<string>>(
    () => new Set(chat.messages.map((message) => message.id)),
    [chat.messages],
  );

  // info 从指定用户消息重生成：内存锚点原位重生成，历史锚点经 parentAnchorId 建分支
  const regenerateFrom = useCallback(
    (messageId: string, modelId?: string): void => {
      if (liveMessageIds.has(messageId)) {
        const anchorIndex = chat.messages.findIndex(
          (message) => message.id === messageId && message.role === 'user',
        );
        if (!modelId || anchorIndex < 0) {
          rawRegenerateFrom(messageId);
          return;
        }
        const anchor = chat.messages[anchorIndex];
        rawSetMessages(chat.messages.slice(0, anchorIndex + 1));
        rawSendMessage(anchor.content, {
          modelId,
          extraBody: {
            ...sendExtraBody,
            parentAnchorId: messageId,
            trigger: 'regenerate-message',
          },
        });
        return;
      }
      // info 历史锚点：回退为主进程分支重生成（避免本地找不到锚点静默失败）
      const target = messages.find(
        (message) => message.id === messageId && message.role === 'user',
      );
      if (!target?.content.trim() || !sessionId) {
        return;
      }
      rawSendMessage(target.content, {
        ...(modelId ? { modelId } : {}),
        extraBody: {
          ...sendExtraBody,
          parentAnchorId: messageId,
          trigger: 'regenerate-message',
        },
      });
    },
    [
      chat.messages,
      liveMessageIds,
      messages,
      rawRegenerateFrom,
      rawSendMessage,
      rawSetMessages,
      sendExtraBody,
      sessionId,
    ],
  );

  // info 重试最近一轮用户消息（错误条动作）
  const retryLastTurn = useCallback((): void => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      // info 当前回溯消息
      const message = messages[index];
      if (message?.role === 'user' && message.id) {
        regenerateFrom(message.id);
        return;
      }
    }
  }, [messages, regenerateFrom]);

  // info yuna 面板数据源（单 Agent 固定一个会话，不提供新建/切换）
  const source = useMemo<YunaPanelChatSource>(
    () => ({
      messages,
      isStreaming,
      sendMessage,
      stopGeneration,
      activeSessionId: sessionId,
      pendingApprovals: chat.pendingApprovals,
      approveApproval: chat.approveApproval,
      denyApproval: chat.denyApproval,
      errorMessage: chat.error?.message ?? null,
      regenerateFrom,
    }),
    [
      chat.approveApproval,
      chat.denyApproval,
      chat.error,
      chat.pendingApprovals,
      isStreaming,
      messages,
      regenerateFrom,
      sendMessage,
      sessionId,
      stopGeneration,
    ],
  );

  return {
    source,
    historyLoading: Boolean(sessionId) && topicMessages.isLoading,
    retryLastTurn,
  };
}
