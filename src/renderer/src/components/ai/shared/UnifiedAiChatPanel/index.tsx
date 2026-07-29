// info UnifiedAiChatPanel — 统一 AI 聊天面板，终端/Edge/Desktop/Wallpaper 共用
// info 通过 featureType + featureSlots 注入 Feature 特有 UI（如 Edge 元素选择、终端工作区路径）
// info 消息展示、审批、思考、模型选择等全部在此统一

import { useMemo, type ReactNode, type JSX } from 'react';
import { V2ChatContent } from '../V2ChatContent';
import { XProviderWrapper } from '../providers/XProviderWrapper';
import type { AiChatPanelConfig } from '../AiChatPanel/types';
import type { UseAiChatResult } from '../hooks/useAiChat';
import { AskUserQuestionCard } from './AskUserQuestionCard';
import { ConversationToolbar } from '../ConversationToolbar';
import { ChatShellHeader } from '../ChatShell/ChatShellHeader';
import {
  ToolbarHeader as MinimalHeader,
  ToolbarTitle as MinimalTitle,
  ToolbarActions as MinimalActions,
  IconButton as MinimalButton,
} from '../ConversationToolbar/styles';
import type { UseConversationSessions } from '../hooks/useConversationSessions';
import {
  PanelWrapper,
  PanelHeader,
  ApprovalBar,
  ApprovalItem,
  ApprovalToolName,
} from './styles';
import { Button, Space } from 'antd';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import type { FileUIPart } from '../Messages/Inputbar/types';
import { useAiSharedThemeContext } from '../providers/AiSharedThemeProvider';
import { AiSharedThemeProvider } from '../providers/AiSharedThemeProvider';
import { Theme } from '../../../../consts/theme';
import type { CSSProperties } from 'react';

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
  chat: UseAiChatResult;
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
  customSendMessage?: (message: string, modelId?: string, files?: FileUIPart[], capabilities?: Record<string, unknown>) => void;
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
  } = props;

  const {
    messages,
    isStreaming,
    chatError,
    sendMessage,
    stopGeneration,
    pendingApprovals,
    approveApproval,
    denyApproval,
    alwaysAllowApproval,
    deleteMessage,
    regenerateLast,
  } = chat;

  // info 发送处理：优先用注入的 customSendMessage（首问自动建会），否则回退 chat.sendMessage
  const handleSend = customSendMessage ?? sendMessage;

  // info 获取当前 AI shared 局部主题，计算 CSS 变量集（提升到 PanelWrapper 层，使 ConversationToolbar 和 V2ChatContent 共享）
  const { theme } = useAiSharedThemeContext();
  const isDark = theme === Theme.Dark;
  const cssVars = useMemo<Record<string, string>>(
    () => ({
      // info 基础色
      '--background': isDark ? 'hsl(220 15% 6%)' : 'hsl(220 20% 98%)',
      '--foreground': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
      '--card': isDark ? 'hsl(220 15% 10%)' : 'hsl(0 0% 100%)',
      '--white': isDark ? '#ffffff' : '#ffffff',

      // info 文本色
      '--text-primary': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
      '--text-desc': isDark ? 'hsl(220 10% 70%)' : 'hsl(220 10% 40%)',
      '--text-secondary': isDark ? 'hsl(220 15% 85%)' : 'hsl(220 15% 30%)',
      '--text-color': isDark ? 'hsl(220 15% 95%)' : 'hsl(220 15% 15%)',
      '--text-dark-gray': isDark ? 'hsl(220 10% 70%)' : 'hsl(220 10% 40%)',
      '--text-gray': isDark ? 'hsl(220 10% 70%)' : 'hsl(220 10% 40%)',

      // info 主色系
      '--primary': isDark ? 'hsl(217 91% 65%)' : 'hsl(217 91% 59%)',
      '--primary-light': isDark ? 'hsla(217 91% 65% / 0.15)' : 'hsla(217 91% 59% / 0.1)',
      '--primary-alpha': isDark ? 'hsla(217 91% 65% / 0.7)' : 'hsla(217 91% 59% / 0.7)',
      '--text-on-primary': '#ffffff',
      '--text-primary-icon': isDark ? 'hsl(217 91% 65%)' : 'hsl(217 91% 59%)',

      // info 边框色
      '--border-color': isDark ? 'hsl(220 15% 30%)' : 'hsl(220 15% 80%)',
      '--border-color-two': isDark ? 'hsl(220 15% 30%)' : 'hsl(220 15% 80%)',

      // info 背景层级
      '--background-secondary': isDark ? 'hsl(220 15% 15%)' : 'hsl(220 15% 94%)',
      '--layout-background': isDark ? 'hsl(220 15% 6%)' : 'hsl(220 20% 98%)',

      // info 侧边栏专用色（确保 ChatShell 三栏与 ResourceList 随 AI shared 主题切换）
      '--sidebar': isDark ? 'hsl(220 15% 9%)' : 'hsl(220 15% 97%)',
      '--sidebar-foreground': isDark ? 'hsl(220 15% 90%)' : 'hsl(220 15% 20%)',
      '--sidebar-background': isDark ? 'hsl(220 15% 9%)' : 'hsl(220 15% 97%)',
      '--sidebar-accent': isDark ? 'hsl(220 15% 16%)' : 'hsl(220 20% 92%)',
      '--sidebar-border': isDark ? 'hsl(220 15% 22%)' : 'hsl(220 15% 88%)',
      '--sidebar-ring': isDark ? 'hsl(217 91% 60%)' : 'hsl(217 91% 59%)',

      // info 状态色
      '--error': isDark ? 'hsl(0 72% 60%)' : 'hsl(0 84% 60%)',

      // info Edge 面板色
      '--edge-panel-background': isDark ? '#2d3139' : '#f0f2f5',

      // info 透明色阶
      '--edge-white-alpha-82': isDark ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.82)',
      '--edge-white-alpha-55': isDark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)',
      '--edge-white-alpha-45': isDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)',
      '--edge-white-alpha-20': isDark ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.20)',
      '--edge-white-alpha-10': isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)',
      '--edge-white-alpha-08': isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
      '--edge-white-alpha-06': isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
    }),
    [isDark],
  );

  // info 构建审批内容
  const approvalContent = useMemo(() => {
    if (!pendingApprovals || pendingApprovals.length === 0) return null;
    if (!approveApproval || !denyApproval) return null;
    return (
      <ApprovalBar>
        {pendingApprovals.map((approval) =>
          approval.toolName === 'askUserQuestion' ? (
            <AskUserQuestionCard
              key={approval.approvalId}
              toolName={approval.toolName}
              toolArgs={approval.toolArgs}
              approvalId={approval.approvalId}
              onSubmit={approveApproval}
              onReject={denyApproval}
            />
          ) : (
            <ApprovalItem key={approval.approvalId}>
              <ApprovalToolName>
                ⚠️ 工具 <strong>{approval.toolName}</strong> 需要您的审批
              </ApprovalToolName>
              <Space size="small">
                <Button type="primary" size="small" icon={<CheckOutlined />}
                  onClick={() => approveApproval(approval.approvalId)}>确认</Button>
                <Button size="small"
                  onClick={() => alwaysAllowApproval?.(approval.approvalId)}>始终同意</Button>
                <Button size="small" danger icon={<CloseOutlined />}
                  onClick={() => denyApproval(approval.approvalId)}>拒绝</Button>
              </Space>
            </ApprovalItem>
          ),
        )}
      </ApprovalBar>
    );
  }, [pendingApprovals, approveApproval, denyApproval, alwaysAllowApproval]);

  // info 构建 V2ChatContent 配置
  const config = useMemo<AiChatPanelConfig>(
    () => ({
      title: title ?? `${featureType} AI 助手`,
      contentRenderer: (content: string) => content,
      placeholder: {
        welcomeTitle: welcomeTitle ?? `${featureType} AI 助手`,
        welcomeDescription: welcomeDescription ?? '输入问题开始对话',
        promptGroups: promptGroups ?? [],
        extractPromptText: (info) => info.data?.description as string | undefined,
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
        aboveSender: (
          <>
            {featureSlots?.aboveSender}
            {approvalContent}
          </>
        ),
      },
      extraErrors,
      onClose,
    }),
    [title, welcomeTitle, welcomeDescription, promptGroups, regenerateLast, modelMenuItems, selectedModelId, onModelChange, isVisionModel, senderExtraFooter, featureSlots?.aboveSender, featureSlots?.senderPrefix, approvalContent, extraErrors, onClose, featureType],
  );

  // info 转换消息格式（AiChatMessage → V2ChatContent 期望的格式）
  const formattedMessages = useMemo(
    () => messages.map((m) => ({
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
      tokenUsage: (m as { tokenUsage?: { inputTokens: number; outputTokens: number; cachedTokens: number; reasoningTokens: number; totalTokens: number } }).tokenUsage,
    })),
    [messages],
  );

  return (
    <XProviderWrapper>
      <PanelWrapper style={cssVars as CSSProperties}>
        {/* info 标题栏：shellMode 用 ChatShellHeader，带会话管理用完整 ConversationToolbar，否则用简化版 */}
        {shellMode ? (
          <ChatShellHeader
            title={conversationSessions?.activeTitle || title || ''}
            onClose={onClose}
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
        ((title || onClose) && (<MinimalHeader>
          <MinimalTitle title={title}>{title || ''}</MinimalTitle>
          <MinimalActions>
            {onClose && (
              <MinimalButton type="button" aria-label="关闭面板" title="关闭" onClick={onClose}>
                <CloseOutlined />
              </MinimalButton>
            )}
          </MinimalActions>
        </MinimalHeader>))
      )}

      {/* info Feature 特有头部 */}
      {featureSlots?.headerExtra && (
        <PanelHeader>{featureSlots.headerExtra}</PanelHeader>
      )}

      {/* info Feature 特有消息上方内容 */}
      {featureSlots?.aboveMessages}

      {/* info 统一聊天组件 */}
      <V2ChatContent
        config={config}
        messages={formattedMessages}
        isStreaming={isStreaming}
        error={chatError}
        onSendMessage={(msg, modelId, capabilities) =>
  handleSend(msg, modelId, capabilities?.files as FileUIPart[] | undefined, capabilities)
}
        onStopGeneration={stopGeneration}
        messagesEndpoint={null}
        onDeleteMessage={deleteMessage}
        knowledgeBaseIds={knowledgeBaseIds}
        knowledgeBaseOptions={knowledgeBaseOptions}
        onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange}
        showPermissionModeToggle={showPermissionModeToggle}
      />
      </PanelWrapper>
    </XProviderWrapper>
  );
}

// info UnifiedAiChatPanel 对外入口：为每个面板实例提供独立的 AI shared 局部主题
export function UnifiedAiChatPanel(props: UnifiedAiChatPanelProps): JSX.Element {
  return (
    <AiSharedThemeProvider>
      <UnifiedAiChatPanelInner {...props} />
    </AiSharedThemeProvider>
  );
}
