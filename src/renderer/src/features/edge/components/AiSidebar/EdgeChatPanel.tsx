// info EdgeChatPanel — Edge 聊天面板（统一流独立模式）
// info 组装 UnifiedAiChatPanel 独立模式接线：chatId/sendExtraBody/历史加载端点与主题
// info 插槽（元素选择标签、ask_user、Edge 快捷操作、模型菜单）复用既有 Edge 特有形态

import { useState, useEffect, useCallback, useMemo, type JSX } from 'react';
import { DownOutlined } from '@ant-design/icons';
import { UnifiedAiChatPanel } from '../../../../components/ai/shared/UnifiedAiChatPanel';
import { AiSharedThemeProvider } from '../../../../components/ai/shared/providers/AiSharedThemeProvider';
import { XProviderWrapper } from '../../../../components/ai/shared/providers/XProviderWrapper';
import { NodeIPCServerUrl } from '../../../../consts/request';
import { getServePort } from '../../../../../setupAxios';
import {
  SidebarWrapper,
  SelectedElementRow,
  SelectedElementTag,
  SelectedElementSelector,
  SelectedElementClearButton,
} from './styles';
import { EdgeSenderFooter } from './components/EdgeSenderFooter';
import { ElementSummaryCard } from './components/ElementSummaryCard';
import { EDGE_QUICK_ACTIONS, EDGE_FEATURE_GUIDE } from './consts/edgePrompts';
import { useEdgeModelSelection } from './hooks/useEdgeModelSelection';
import type { CapturedElement } from './types';
import type { EdgeConversationSessions } from './hooks/useEdgeConversationSessions';

interface EdgeChatPanelProps {
  conversationSessions: EdgeConversationSessions;
  // info Edge 请求扩展参数（静态部分）与发送请求体扩展
  sendExtraBody: Record<string, unknown>;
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

export function EdgeChatPanel(props: EdgeChatPanelProps): JSX.Element {
  const {
    conversationSessions,
    sendExtraBody,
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

  // info 历史加载端点：sessions/get（useTopicMessages 固定 POST topicId，agent-session 前缀分流兼容）
  const messagesEndpoint = useMemo<string>(
    () =>
      `http://localhost:${getServePort()}/api${NodeIPCServerUrl.EdgeAISessionsGet}`,
    [],
  );

  // info 历史加载主题：edge:<conversationId>（与 IpcChatTransport 写入侧同一前缀约定）
  const chatTopicId = useMemo<string | undefined>(() => {
    const activeId = conversationSessions.activeSessionId;
    return activeId ? `edge:${activeId}` : undefined;
  }, [conversationSessions.activeSessionId]);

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

  // info 输入框上方插槽：元素上下文标签（可点击展开详情）
  const aboveSender = useMemo(() => (
    <>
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
  ), [
    selectedElement,
    showElementDetail,
    handleToggleElementDetail,
    handleClearElement,
  ]);

  return (
    <SidebarWrapper className={className}>
      <AiSharedThemeProvider>
        <XProviderWrapper>
          <UnifiedAiChatPanel
            featureType="edge"
            featureSlots={{
              // info 输入框上方：元素上下文标签（可点击展开详情）
              aboveSender,
              // info Sender footer 前缀（元素选择按钮 + 截图按钮）
              senderPrefix: senderPrefixContent,
            }}
            // info 独立模式：统一流内部状态管理（消息/流式/审批/重生成）
            chatId={conversationSessions.activeSessionId ?? undefined}
            sendExtraBody={sendExtraBody}
            chatTopicId={chatTopicId}
            chatMessagesEndpoint={messagesEndpoint}
            conversationSessions={conversationSessions}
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
