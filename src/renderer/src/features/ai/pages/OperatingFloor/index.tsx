import React, { useMemo, useState, useEffect } from 'react';
import styled from 'styled-components';
import type { AxiosResponse } from 'axios';
import { UnifiedAiChatPanel } from '../../../../components/ai/shared/UnifiedAiChatPanel';
import { ChatShell } from '../../../../components/ai/shared/ChatShell';
import { SessionResourceList } from '../../../../components/ai/shared/ResourceList/SessionResourceList';
import { useAppAiPanel } from './hooks/useAppAiPanel';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import { useChatKnowledgeBaseScope } from '../../../../hooks/useChatKnowledgeBaseScope';
import { useAIKnowledgeList } from '../../../../apis/ai/knowledge';
import { TracePane } from '../TraceSettings/components/TracePane';
import type { TracePanePayload } from '../TraceSettings/components/TracePane';
import { useTraceSettings } from '../TraceSettings/hooks/useTraceSettings';
import { useGetSessionTraceId } from '../../../../apis/ai/sessions';

// info Shell 容器
const Container = styled.div`
  height: 100%;
  width: 100%;
`;

export const OperatingFloor = () => {
  // info App AI 面板状态管理
  const { chat, conversationSessions, handleSendMessage } = useAppAiPanel();

  // info Trace 设置（控制右侧面板显示）
  const { isTraceEnabled } = useTraceSettings();

  // info 模型选择
  const {
    modelMenuItems,
    selectedModelId,
    isVisionModel,
    handleModelChange: onMenuModelChange,
  } = useModelSelection();

  // info 知识库选择状态管理
  const { selectedBaseIds, setSelectedBaseIds } = useChatKnowledgeBaseScope();

  // info 知识库列表数据（自动请求）
  const [knowledgeListResult] = useAIKnowledgeList();

  // info 知识库选项列表（转换 API 返回数据为 Select 兼容格式）
  const knowledgeBaseOptions = useMemo(() => {
    const list = knowledgeListResult.data?.list;
    if (!list) return [];
    return list.map((kb) => ({ id: kb.id, name: kb.name }));
  }, [knowledgeListResult.data?.list]);

  // info 将 antd MenuClickEventHandler 适配为 (modelId: string) => void
  const handleModelChange = useMemo(
    () => (modelId: string) => {
      onMenuModelChange({ key: modelId, keyPath: [modelId] } as never);
    },
    [onMenuModelChange],
  );

  // info 获取会话 traceId 的 API
  const { getSessionTraceId } = useGetSessionTraceId();
  // info 当前会话的真实 traceId（从后端 AgentSessionRuntimeService 获取）
  const [sessionTraceId, setSessionTraceId] = useState<string | null>(null);

  // info 当活跃会话切换或消息列表有更新时，拉取后端真实 traceId
  useEffect(() => {
    if (!conversationSessions.activeSessionId) {
      setSessionTraceId(null);
      return;
    }

    let cancelled = false;
    getSessionTraceId(conversationSessions.activeSessionId)
      .then((result: AxiosResponse<{ data: { traceId: string | null } }>) => {
        if (cancelled) return;
        const traceId = result?.data?.data?.traceId ?? null;
        setSessionTraceId(traceId);
      })
      .catch(() => {
        if (!cancelled) setSessionTraceId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [
    conversationSessions.activeSessionId,
    chat.messages.length,
    getSessionTraceId,
  ]);

  // info 左侧会话列表面板内容
  const sidebarContent = useMemo(
    () => (
      <SessionResourceList
        sessions={conversationSessions.list}
        activeSessionId={conversationSessions.activeSessionId}
        loading={conversationSessions.loading}
        onSelect={conversationSessions.select}
        onNew={conversationSessions.createNew}
        onDelete={conversationSessions.remove}
        onRename={conversationSessions.rename}
        onClearAll={conversationSessions.clearAll}
      />
    ),
    [
      conversationSessions.list,
      conversationSessions.activeSessionId,
      conversationSessions.loading,
      conversationSessions.select,
      conversationSessions.createNew,
      conversationSessions.remove,
      conversationSessions.rename,
      conversationSessions.clearAll,
    ],
  );

  // info 中心聊天区内容
  const centerContent = useMemo(
    () => (
      <UnifiedAiChatPanel
        featureType="app"
        chat={chat}
        shellMode
        conversationSessions={conversationSessions}
        customSendMessage={handleSendMessage}
        modelMenuItems={modelMenuItems}
        selectedModelId={selectedModelId}
        onModelChange={handleModelChange}
        isVisionModel={isVisionModel}
        knowledgeBaseIds={selectedBaseIds}
        knowledgeBaseOptions={knowledgeBaseOptions}
        onKnowledgeBaseIdsChange={setSelectedBaseIds}
      />
    ),
    [
      chat,
      conversationSessions,
      handleSendMessage,
      modelMenuItems,
      selectedModelId,
      handleModelChange,
      isVisionModel,
      selectedBaseIds,
      knowledgeBaseOptions,
      setSelectedBaseIds,
    ],
  );

  // info 从当前会话派生 Trace payload（traceId 从后端 AgentSessionRuntimeService 获取）
  const tracePayload = useMemo<TracePanePayload | null>(() => {
    // info trace 未开启或无活跃会话时不渲染
    if (!isTraceEnabled || !conversationSessions.activeSessionId) return null;

    // info 从会话列表中获取当前活跃会话
    const activeSession = conversationSessions.list.find(
      (s) => s.id === conversationSessions.activeSessionId,
    );
    if (!activeSession) return null;

    // info 使用后端真实 traceId，如果尚未获取到则返回 null
    if (!sessionTraceId) return null;

    return {
      topicId: activeSession.id,
      traceId: sessionTraceId,
    };
  }, [
    isTraceEnabled,
    conversationSessions.activeSessionId,
    conversationSessions.list,
    sessionTraceId,
  ]);

  // info 右侧 Trace 面板内容
  const rightPaneContent = useMemo(() => {
    if (!isTraceEnabled) return null;

    return <TracePane payload={tracePayload} />;
  }, [isTraceEnabled, tracePayload]);

  return (
    <Container>
      <ChatShell
        sidebar={sidebarContent}
        center={centerContent}
        rightPane={rightPaneContent}
        rightPaneOpen={isTraceEnabled}
        storageKeyPrefix="APP_CHAT_SHELL"
      />
    </Container>
  );
};
