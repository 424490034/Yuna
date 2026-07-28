import React, { useMemo } from 'react';
import styled from 'styled-components';
import { UnifiedAiChatPanel } from '../../../../components/ai/shared/UnifiedAiChatPanel';
import { ChatShell } from '../../../../components/ai/shared/ChatShell';
import { SessionResourceList } from '../../../../components/ai/shared/ResourceList/SessionResourceList';
import { useAppAiPanel } from './hooks/useAppAiPanel';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import { useChatKnowledgeBaseScope } from '../../../../hooks/useChatKnowledgeBaseScope';
import { useAIKnowledgeList } from '../../../../apis/ai/knowledge';

// info Shell 容器
const Container = styled.div`
  height: 100%;
  width: 100%;
`;

export const OperatingFloor = () => {
  // info App AI 面板状态管理
  const { chat, conversationSessions, handleSendMessage } = useAppAiPanel();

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

  return (
    <Container>
      <ChatShell
        sidebar={sidebarContent}
        center={centerContent}
        storageKeyPrefix="APP_CHAT_SHELL"
      />
    </Container>
  );
};
