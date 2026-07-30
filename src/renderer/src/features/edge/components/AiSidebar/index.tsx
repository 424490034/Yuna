// info Edge AI 侧栏 — UnifiedAiChatPanel 的 Edge 适配层
// info 仅注入 Edge 特有：元素选择、整页分析、Skills、Edge 快捷操作
// info 消息展示、审批、思考、模型选择等全部由 UnifiedAiChatPanel 统一处理

import { useState, useEffect, useCallback, useMemo, type JSX } from 'react';
import { DownOutlined } from '@ant-design/icons';
import type { FileUIPart } from '../../../../components/ai/shared/Messages/Inputbar/types';
import {
  UnifiedAiChatPanel,
  type FeatureSlots,
} from '../../../../components/ai/shared/UnifiedAiChatPanel';
import type { UseAiChatResult } from '../../../../components/ai/shared/hooks/useAiChat';
import { AiSharedThemeProvider } from '../../../../components/ai/shared/providers/AiSharedThemeProvider';
import { XProviderWrapper } from '../../../../components/ai/shared/providers/XProviderWrapper';

import {
  SidebarWrapper,
  SelectedElementRow,
  SelectedElementTag,
  SelectedElementSelector,
  SelectedElementClearButton,
} from './styles';
import { EdgeSenderFooter } from './components/EdgeSenderFooter';
import { AskUserInput } from './components/AskUserInput';
import { ElementSummaryCard } from './components/ElementSummaryCard';
import { EDGE_QUICK_ACTIONS, EDGE_FEATURE_GUIDE } from './consts/edgePrompts';
import { useEdgeModelSelection } from './hooks/useEdgeModelSelection';
import type {
  CapturedElement,
} from './types';
import type { EdgeConversationSessions } from './hooks/useEdgeConversationSessions';

interface AiSidebarProps {
  chat: UseAiChatResult;
  conversationSessions: EdgeConversationSessions;
  // info 自定义发送（首问自动建会），透传给 UnifiedAiChatPanel
  customSendMessage?: (message: string, modelId?: string, files?: FileUIPart[]) => void;
  selectedElement: CapturedElement | null;
  isElementSelectionSupported: boolean;
  onClearElement: () => void;
  selectionMode: 'idle' | 'selecting' | 'selected';
  onStartElementSelection: () => void;
  onCancelElementSelection: () => void;
  // info 手动截图回调（由 useEdgeAiPanel.handleManualScreenshot 传入）
  onManualScreenshot?: () => void;
  className?: string;
  onClose?: () => void;
  title?: string;
}

export function AiSidebar(props: AiSidebarProps): JSX.Element {
  const {
    chat,
    conversationSessions,
    customSendMessage,
    selectedElement,
    isElementSelectionSupported,
    onClearElement,
    selectionMode,
    onStartElementSelection,
    onCancelElementSelection,
    onManualScreenshot,
    className,
    onClose,
    title,
  } = props;

  // info 元素详情展开状态（默认不展示，点击 tag 后切换）
  const [showElementDetail, setShowElementDetail] = useState(false);

  // info 选中元素变化时重置展开状态
  useEffect(() => {
    setShowElementDetail(false);
  }, [selectedElement]);

  // info 切换元素详情展示
  const handleToggleElementDetail = useCallback(() => {
    setShowElementDetail((prev) => !prev);
  }, []);

  // info 清除元素时同时收起详情
  const handleClearElement = useCallback(() => {
    setShowElementDetail(false);
    onClearElement();
  }, [onClearElement]);

  const {
    modelMenuItems,
    selectedModelId,
    isVisionModel,
    handleModelChange: onMenuModelChange,
  } = useEdgeModelSelection();

  // info 将 antd MenuClickEventHandler 适配为 (modelId: string) => void
  const handleModelChange = useMemo(
    () => (modelId: string) => {
      onMenuModelChange({ key: modelId, keyPath: [modelId] } as never);
    },
    [onMenuModelChange],
  );

  // info Edge 特有 sender 前缀（元素选择按钮 + 截图按钮，模型选择由共享 Inputbar 统一处理）
  const senderPrefixContent = useMemo(() => (
    <EdgeSenderFooter
      selectionMode={selectionMode}
      isElementSelectionSupported={isElementSelectionSupported}
      onStartElementSelection={onStartElementSelection}
      onCancelElementSelection={onCancelElementSelection}
      onManualScreenshot={onManualScreenshot}
    />
  ), [
    selectionMode,
    isElementSelectionSupported,
    onStartElementSelection,
    onCancelElementSelection,
    onManualScreenshot,
  ]);

  // info Feature 特有插槽
  const featureSlots: FeatureSlots = {
    // info 输入框上方：元素上下文标签（可点击展开详情）+ ask_user 问题输入框
    aboveSender: (
      <>
        {chat.pendingUserQuestion ? (
          <AskUserInput
            question={chat.pendingUserQuestion}
            onSubmit={(answer) => chat.sendMessage(answer, selectedModelId)}
          />
        ) : null}
        {selectedElement ? (
          <SelectedElementRow>
            <SelectedElementTag
              title={selectedElement.selector}
              onClick={handleToggleElementDetail}
              style={{ cursor: 'pointer' }}
            >
              <DownOutlined
                style={{
                  fontSize: 10,
                  transition: 'transform 0.2s',
                  transform: showElementDetail ? 'rotate(0deg)' : 'rotate(-90deg)',
                }}
              />
              <SelectedElementSelector>
                {selectedElement.selector}
              </SelectedElementSelector>
              <SelectedElementClearButton
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleClearElement();
                }}
                aria-label="清除已选元素"
              >
                {'×'}
              </SelectedElementClearButton>
            </SelectedElementTag>
          </SelectedElementRow>
        ) : null}
        {showElementDetail && selectedElement ? (
          <ElementSummaryCard element={selectedElement} />
        ) : null}
      </>
    ),
    // info Sender footer 前缀（元素选择按钮）
    senderPrefix: senderPrefixContent,
  };

  return (
    <SidebarWrapper className={className}>
      <AiSharedThemeProvider>
        <XProviderWrapper>
          <UnifiedAiChatPanel
            featureType="edge"
            featureSlots={featureSlots}
            chat={chat}
            conversationSessions={conversationSessions}
            customSendMessage={customSendMessage}
            title={title ?? 'Edge AI 助手'}
            welcomeTitle="Edge AI 助手"
            welcomeDescription="点击下方快捷操作，或直接输入问题开始对话"
            promptGroups={[
              { items: [EDGE_QUICK_ACTIONS], subItemBackground: 'transparent' },
              {
                items: [EDGE_FEATURE_GUIDE],
                subItemBackground: 'var(--edge-white-alpha-06)',
              },
            ]}
            modelMenuItems={modelMenuItems}
            selectedModelId={selectedModelId}
            isVisionModel={isVisionModel}
            onModelChange={handleModelChange}
            onClose={onClose}
            showPermissionModeToggle={false}
          />
        </XProviderWrapper>
      </AiSharedThemeProvider>
    </SidebarWrapper>
  );
}
