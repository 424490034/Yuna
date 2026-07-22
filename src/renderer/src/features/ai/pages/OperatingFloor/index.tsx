import React, { useMemo } from 'react';
import styled from 'styled-components';
import { UnifiedAiChatPanel } from '../../../../components/ai/shared/UnifiedAiChatPanel';
import { useAppAiPanel } from './hooks/useAppAiPanel';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import { useChatKnowledgeBaseScope } from '../../../../hooks/useChatKnowledgeBaseScope';
import { useAIKnowledgeList } from '../../../../apis/ai/knowledge';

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

  return (
    <Container>
      <UnifiedAiChatPanel
        featureType="app"
        chat={chat}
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
    </Container>
  );
};
