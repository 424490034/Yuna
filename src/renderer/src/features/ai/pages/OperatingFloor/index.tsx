import React, { useMemo } from 'react';
import styled from 'styled-components';
import { UnifiedAiChatPanel } from '../../../../components/ai/shared/UnifiedAiChatPanel';
import { useAppAiPanel } from './hooks/useAppAiPanel';
import { useModelSelection } from '../../../openclaw/hooks/useModelSelection';
import { ConfigProvider, theme } from 'antd';
import { XProvider } from '@ant-design/x';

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

  // info 将 antd MenuClickEventHandler 适配为 (modelId: string) => void
  const handleModelChange = useMemo(
    () => (modelId: string) => {
      onMenuModelChange({ key: modelId, keyPath: [modelId] } as never);
    },
    [onMenuModelChange],
  );

  return (
    <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
      <XProvider theme={{ algorithm: theme.darkAlgorithm }}>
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
          />
        </Container>
      </XProvider>
    </ConfigProvider>
  );
};
