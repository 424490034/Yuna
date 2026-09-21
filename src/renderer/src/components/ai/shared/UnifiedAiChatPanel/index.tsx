// info UnifiedAiChatPanel — 统一 AI 聊天面板，终端/Edge/Desktop/Wallpaper 共用
// info 通过 featureType + featureSlots 注入 Feature 特有 UI（如 Edge 元素选择、终端工作区路径）
// info 消息展示、审批、思考、模型选择等全部在此统一
// info 思考/工具显隐状态持久化到 localStorage（跨窗口自动同步），下次进入自动恢复

import { useCallback, useMemo, type ReactNode, type JSX } from 'react';
import { V2ChatContent } from '../V2ChatContent';
import { V2ChatContentChat } from '../V2ChatContent/V2ChatContentChat';
import { XProviderWrapper } from '../providers/XProviderWrapper';
import type { AiChatPanelConfig } from '../AiChatPanel/types';
import type { UseAiChatResult } from '../hooks/useAiChat';
import { ConversationToolbar } from '../ConversationToolbar';
import { ChatShellHeader } from '../ChatShell/ChatShellHeader';
import {
  ToolbarHeader as MinimalHeader,
  ToolbarTitle as MinimalTitle,
  ToolbarActions as MinimalActions,
  IconButton as MinimalButton,
} from '../ConversationToolbar/styles';
import type { UseConversationSessions } from '../hooks/useConversationSessions';
import { PanelWrapper, PanelHeader } from './styles';
import { CloseOutlined } from '@ant-design/icons';
import type { FileUIPart } from '../Messages/Inputbar/types';
import type { ComposerContextValue } from '../Messages/Inputbar/composer/ComposerContext';
import { useToolApprovalComposerOverrides } from '../Messages/Inputbar/composer/useToolApprovalComposerOverrides';
import { StorageKey } from '../../../../consts/storage';
import { useLatestStorageValue } from '../../../../hooks/useLatestStorageValue';

// ─── 类型 ───

// info Feature 类型
export type FeatureType = 'terminal' | 'edge' | 'desktop' | 'wallpaper' | 'app';

// info Feature 特有 UI 插槽
export interface FeatureSlots {
  // info 面板头部额外内容（如终端工作区路径、Edge 页面标题）
  headerExtra?: ReactNode;
  // info 输入框上方额外内容（如 Edge 元素选择标签、页面上下文标签）
  aboveSender?: ReactNode;
  // info 消息列表上方额外内容（如 Edge 元素摘要卡片）
  aboveMessages?: ReactNode;
  // info Sender footer 前缀内容（渲染在模型选择器旁边，如终端模式切换器）
  senderPrefix?: ReactNode;
}

// info 面板 Props
export interface UnifiedAiChatPanelProps {
  featureType: FeatureType;
  featureSlots?: FeatureSlots;
  // info 桥接模式：外部 chat 状态（useAiChat 直连 SSE）；独立模式（chatId）可省略
  chat?: UseAiChatResult | null;
  title?: string;
  welcomeTitle?: string;
  welcomeDescription?: string;
  promptGroups?: AiChatPanelConfig['placeholder']['promptGroups'];
  modelMenuItems?: AiChatPanelConfig['sender']['modelMenuItems'];
  selectedModelId?: string;
  onModelChange?: (modelId: string) => void;
  // info 当前选中模型是否支持视觉/多模态（控制附件显隐，默认 true）
  isVisionModel?: boolean;
  // info Edge 特有：sender 底部额外操作栏
  senderExtraFooter?: (actionNode: ReactNode) => ReactNode;
  // info 会话管理者（可选，注入后启用标题栏 + 历史会话列表 + 新建/切换/删除/重命名）
  conversationSessions?: UseConversationSessions;
  // info 自定义发送处理（可选，用于首问自动建会等场景）；未提供时回退 chat.sendMessage
  customSendMessage?: (
    message: string,
    modelId?: string,
    files?: FileUIPart[],
    capabilities?: Record<string, unknown>,
  ) => void;
  // info 额外错误提示
  extraErrors?: ReactNode;
  // info 关闭回调
  onClose?: () => void;
  // info 选中的知识库 ID 列表
  knowledgeBaseIds?: number[];
  // info 知识库选项列表（用于知识库选择器展示）
  knowledgeBaseOptions?: Array<{ id: number; name: string }>;
  // info 知识库选中变化回调
  onKnowledgeBaseIdsChange?: (ids: number[]) => void;
  // info 是否显示运行时模式切换按钮（默认 true，Edge 等场景传 false 隐藏）
  showPermissionModeToggle?: boolean;
  // info Shell 模式：true 时使用 ChatShellHeader（仅标题+主题+关闭），会话列表由外层 ChatShell 管理
  shellMode?: boolean;
  // info 独立模式：对话 ID（与 chat 互斥；提供时走 V2ChatContentChat 统一流独立模式，
  // info 消息/流式/审批/重生成全部由 V2ChatContentChat 内部状态管理）
  chatId?: string;
  // info 独立模式：发送时透传的请求体扩展（如 edgeParams，与 IpcChatTransport transportBody 保持一致）
  sendExtraBody?: Record<string, unknown>;
  // info 独立模式：历史加载主题（如 edge:<conversationId>，useTopicMessages 分页拉取）
  chatTopicId?: string;
  // info 独立模式：历史加载端点（sessions/get，POST topicId）
  chatMessagesEndpoint?: string;
}

// ─── 组件 ───

function UnifiedAiChatPanelInner(props: UnifiedAiChatPanelProps): JSX.Element {
  const {
    featureType,
    featureSlots,
    chat,
    title,
    welcomeTitle,
    welcomeDescription,
    promptGroups,
    modelMenuItems,
    selectedModelId,
    onModelChange,
    isVisionModel,
    senderExtraFooter,
    conversationSessions,
    customSendMessage,
    extraErrors,
    onClose,
    knowledgeBaseIds,
    knowledgeBaseOptions,
    onKnowledgeBaseIdsChange,
    showPermissionModeToggle,
    shellMode,
    chatId,
    sendExtraBody,
    chatTopicId,
    chatMessagesEndpoint,
  } = props;

  // info 模式判定：chat 注入为桥接模式（useAiChat 直连 SSE）；chatId 注入为独立模式（统一流）
  const hasChat = !!chat;

  // info 桥接模式解构（独立模式时 chat 为 undefined，消息/流式/审批由 V2ChatContentChat 内部管理）
  const {
    messages,
    isStreaming,
    chatError,
    sendMessage,
    stopGeneration,
    pendingApprovals,
    approveApproval,
    denyApproval,
    sessionAutoApprove,
    setSessionAutoApprove,
    deleteMessage,
    regenerateLast,
  } = chat ?? ({} as UseAiChatResult);

  // info 思考/工具显隐控制状态（持久化到 localStorage；shellMode 时由 ChatShellHeader 常驻展示，非 shell 由 V2ChatContent 内部悬浮按钮管理）
  const [showThinkingValue, updateShowThinking] = useLatestStorageValue<boolean>(
    StorageKey.AiShowThinking,
    true,
  );
  const [showToolsValue, updateShowTools] = useLatestStorageValue<boolean>(
    StorageKey.AiShowTools,
    true,
  );
  // info 收窄类型：localStorage 无值时回退默认全部显示
  const showThinking = showThinkingValue ?? true;
  const showTools = showToolsValue ?? true;

  // info 切换思考展示（更新状态并持久化）
  const handleToggleThinking = useCallback(() => {
    updateShowThinking(!showThinking);
  }, [showThinking, updateShowThinking]);

  // info 切换工具展示（更新状态并持久化）
  const handleToggleTools = useCallback(() => {
    updateShowTools(!showTools);
  }, [showTools, updateShowTools]);

  // info 发送处理：优先用注入的 customSendMessage（首问自动建会），否则回退 chat.sendMessage
  const handleSend = customSendMessage ?? sendMessage;

  // info 工具审批 Composer 覆盖层 — 审批时替换主 Inputbar
  const overrides = useToolApprovalComposerOverrides({
    pendingApprovals,
    approveApproval,
    denyApproval,
    sessionAutoApprove,
    onToggleSessionAutoApprove: setSessionAutoApprove,
  });

  // info Composer 上下文（传递给 V2ChatContent → ConversationComposerSlot）
  const composerContext = useMemo<ComposerContextValue>(
    () => ({ overrides }),
    [overrides],
  );

  // info 构建 V2ChatContent 配置
  const config = useMemo<AiChatPanelConfig>(
    () => ({
      title: title ?? `${featureType} AI 助手`,
      contentRenderer: (content: string) => content,
      placeholder: {
        welcomeTitle: welcomeTitle ?? `${featureType} AI 助手`,
        welcomeDescription: welcomeDescription ?? '输入问题开始对话',
        promptGroups: promptGroups ?? [],
        extractPromptText: (info) =>
          info.data?.description as string | undefined,
      },
      onRegenerate: regenerateLast,
      sender: {
        modelMenuItems: modelMenuItems ?? [],
        selectedModelId: selectedModelId ?? '',
        onModelChange: onModelChange ?? (() => {}),
        // info 按模型多模态能力控制附件显隐（未传默认 true，向后兼容）
        isVisionModel,
        extraFooter: senderExtraFooter,
        senderPrefix: featureSlots?.senderPrefix,
        aboveSender: featureSlots?.aboveSender,
      },
      extraErrors,
      onClose,
    }),
    [
      title,
      welcomeTitle,
      welcomeDescription,
      promptGroups,
      regenerateLast,
      modelMenuItems,
      selectedModelId,
      onModelChange,
      isVisionModel,
      senderExtraFooter,
      featureSlots?.aboveSender,
      featureSlots?.senderPrefix,
      extraErrors,
      onClose,
      featureType,
    ],
  );

  // info 转换消息格式（AiChatMessage → V2ChatContent 期望的格式）；
  // info 独立模式（无 chat 注入）messages 为 undefined，V2ChatContentChat 内部自管消息，此处按空列表兜底
  const formattedMessages = useMemo(
    () =>
      (messages ?? []).map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant',
        content: m.content,
        thinking: m.thinking,
        // info 透传结构化工具调用/结果 parts（供 ThoughtChain 渲染为独立节点）
        toolParts: m.toolParts,
        timestamp: m.timestamp,
        // info 透传附件列表（供 V2ChatContent 映射为 FilePart 展示）
        files: m.files,
        // info 透传 Token 用量用于消息底部展示
        tokenUsage: (
          m as {
            tokenUsage?: {
              inputTokens: number;
              outputTokens: number;
              cachedTokens: number;
              reasoningTokens: number;
              totalTokens: number;
            };
          }
        ).tokenUsage,
      })),
    [messages],
  );

  return (
    <XProviderWrapper>
      <PanelWrapper>
        {/* info 标题栏：shellMode 用 ChatShellHeader，带会话管理用完整 ConversationToolbar，否则用简化版 */}
        {shellMode ? (
          <ChatShellHeader
            title={conversationSessions?.activeTitle || title || ''}
            onClose={onClose}
            showThinking={showThinking}
            showTools={showTools}
            onToggleThinking={handleToggleThinking}
            onToggleTools={handleToggleTools}
          />
        ) : conversationSessions ? (
          <ConversationToolbar
            title={conversationSessions.activeTitle || title || ''}
            sessions={conversationSessions.list}
            activeSessionId={conversationSessions.activeSessionId}
            loading={conversationSessions.loading}
            onSelect={conversationSessions.select}
            onNew={conversationSessions.createNew}
            onDelete={conversationSessions.remove}
            onRename={conversationSessions.rename}
            onClearAll={conversationSessions.clearAll}
            onClose={onClose}
          />
        ) : (
          /* info 简化标题栏（未启用会话管理时，至少显示标题和关闭按钮） */
          (title || onClose) && (
            <MinimalHeader>
              <MinimalTitle title={title}>{title || ''}</MinimalTitle>
              <MinimalActions>
                {onClose && (
                  <MinimalButton
                    type="button"
                    aria-label="关闭面板"
                    title="关闭"
                    onClick={onClose}
                  >
                    <CloseOutlined />
                  </MinimalButton>
                )}
              </MinimalActions>
            </MinimalHeader>
          )
        )}

        {/* info Feature 特有头部 */}
        {featureSlots?.headerExtra && (
          <PanelHeader>{featureSlots.headerExtra}</PanelHeader>
        )}

        {/* info Feature 特有消息上方内容 */}
        {featureSlots?.aboveMessages}

        {/* info 统一聊天组件：桥接模式走 V2ChatContent（chat 状态外部注入），独立模式走 V2ChatContentChat（统一流内部状态） */}
        {hasChat ? (
          <V2ChatContent
            config={config}
            featureType={featureType}
            messages={formattedMessages}
            isStreaming={isStreaming}
            error={chatError}
            onSendMessage={(msg, modelId, capabilities) =>
              handleSend(
                msg,
                modelId,
                capabilities?.files as FileUIPart[] | undefined,
                capabilities,
              )
            }
            onStopGeneration={stopGeneration}
            messagesEndpoint={null}
            // info 本地消息模式（useAiChat 直连 SSE）：重新生成走 anchor 语义（主进程建 assistant 分支），
            // 依赖 B1 clientMessageId 保证渲染端 ID == DB ID
            regenerateMode="anchor"
            onRegenerateFrom={(anchorMessageId) =>
              chat.regenerateFrom(anchorMessageId, config.sender.selectedModelId)
            }
            onDeleteMessage={deleteMessage}
            knowledgeBaseIds={knowledgeBaseIds}
            knowledgeBaseOptions={knowledgeBaseOptions}
            onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange}
            showPermissionModeToggle={showPermissionModeToggle}
            composerContext={composerContext}
            showThinking={shellMode ? showThinking : undefined}
            showTools={shellMode ? showTools : undefined}
            onToggleThinking={shellMode ? handleToggleThinking : undefined}
            onToggleTools={shellMode ? handleToggleTools : undefined}
          />
        ) : (
          <V2ChatContentChat
            chatId={chatId}
            sendExtraBody={sendExtraBody}
            topicId={chatTopicId}
            messagesEndpoint={chatMessagesEndpoint}
            config={config}
            featureType={featureType}
            knowledgeBaseIds={knowledgeBaseIds}
            knowledgeBaseOptions={knowledgeBaseOptions}
            onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange}
            showPermissionModeToggle={showPermissionModeToggle}
            // info 独立模式：审批 Composer 覆盖层由 V2ChatContentChat 内部状态生成（不传外部 composerContext）
            showThinking={shellMode ? showThinking : undefined}
            showTools={shellMode ? showTools : undefined}
            onToggleThinking={shellMode ? handleToggleThinking : undefined}
            onToggleTools={shellMode ? handleToggleTools : undefined}
          />
        )}
      </PanelWrapper>
    </XProviderWrapper>
  );
}

// info UnifiedAiChatPanel 对外入口
// info 主题由外层 AiSharedThemeProvider 提供（如 OperatingFloor），本组件不再自建主题上下文
export function UnifiedAiChatPanel(
  props: UnifiedAiChatPanelProps,
): JSX.Element {
  return <UnifiedAiChatPanelInner {...props} />;
}
