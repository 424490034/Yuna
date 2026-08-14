// info MessageItemRenderer - 单条消息渲染组件
// info 从 XMessageList 提取，负责编辑模式、多选模式和正常模式的渲染分支
// info 操作回调通过 XBubbleFooterActionContext 传递，不再通过 props 层层传递
// info 支持 useMessageFrame 开关切换 XBubble / MessageFrame 渲染路径
import React, { useCallback, useMemo } from 'react';
import { Checkbox } from 'antd';
import { XBubble } from '../XBubble/XBubble';
import { MessageEditor } from '../../MessageEditor';
// Phase 1: 消息进入动画
import { getMessageEnterMotionVariant } from '../../motion/messageEnterMotion';
import { AnimatedMessageContainer } from '../../motion/messageEnterMotion.styles';
// Phase 2: MessageFrame 容器
import { MessageFrame } from '../frame/MessageFrame';
import { BubbleContent } from '../BubbleContent';
import { MessageErrorBoundary } from '../ErrorBlock/MessageErrorBoundary';
import { useXBubbleFooterActions } from '../XBubble/XBubbleFooterActionContext';
import { useMessageExport } from '../../hooks/useMessageExport';
import type { XBubbleExtraAction } from '../XBubble/XBubble.types';
import type { YuanUIMessage } from '../../../types/message';
import * as S from './XMessageList.styles';

// info MessageItemRenderer Props 定义
// info 仅保留数据 props 和编辑相关回调，操作回调通过 XBubbleFooterActionContext 获取
export interface MessageItemRendererProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 是否流式
  isStreaming: boolean;
  // info 是否最后一条 assistant
  isLastAssistant: boolean;
  // info 当前编辑消息 ID
  editingId: string | null;
  // info 是否多选模式
  isMultiSelect: boolean;
  // info 已选消息 ID 集合
  selectedIds: Set<string>;
  // info 流式平滑后的文本
  smoothedContent: string;
  // info 外部自定义操作项
  extraActions?: XBubbleExtraAction[];
  // info 编辑保存回调
  onSaveEdit?: (messageId: string, content: string) => Promise<void>;
  // info 编辑保存并重发回调
  onResendEdit?: (messageId: string, content: string) => Promise<void>;
  // info 取消编辑
  onCancelEdit?: () => void;
  // info 切换选择回调
  onToggleSelection: (id: string) => void;
  // info 是否显示骨架屏占位块（流式无内容时在气泡内容区渲染）
  showPlaceholder?: boolean;
  // ========== Phase 1: 消息进入动画 ==========
  // info 进入动画中的消息 ID 集合
  enteringMessageIds?: ReadonlySet<string>;
  // info 消息样式（inline/bubble），影响用户消息的进入动画变体
  messageStyle?: 'inline' | 'bubble';
  // ========== Phase 2: MessageFrame 集成 ==========
  // info 是否使用 MessageFrame 替代 XBubble 渲染
  useMessageFrame?: boolean;
}

/**
 * MessageItemRenderer - 单条消息渲染组件
 * 负责根据消息状态选择渲染分支：编辑模式、多选模式或正常模式
 * 支持 useMessageFrame 开关切换 XBubble / MessageFrame 渲染路径
 */
export const MessageItemRenderer: React.FC<MessageItemRendererProps> = ({
  message,
  isStreaming,
  isLastAssistant,
  editingId,
  isMultiSelect,
  selectedIds,
  smoothedContent,
  extraActions,
  onSaveEdit,
  onResendEdit,
  onCancelEdit,
  onToggleSelection,
  showPlaceholder,
  // Phase 1: 消息进入动画
  enteringMessageIds,
  messageStyle = 'bubble',
  // Phase 2: MessageFrame 集成
  useMessageFrame = false,
}) => {
  // info 所有 Hook 必须在条件返回前调用（React Hooks 规则）
  // Phase 2: XBubbleFooterActions - 从 Context 获取操作回调
  const footerActions = useXBubbleFooterActions();

  // info 消息导出 hook
  const { exportMessageAsMarkdown } = useMessageExport();

  // info 导出 Markdown 回调
  const handleExportMarkdown = useCallback(
    (msg: YuanUIMessage) => {
      void exportMessageAsMarkdown(msg);
    },
    [exportMessageAsMarkdown],
  );

  // info 导出 Markdown（含思维链）回调
  const handleExportMarkdownWithReasoning = useCallback(
    (msg: YuanUIMessage) => {
      void exportMessageAsMarkdown(msg, { includeReasoning: true });
    },
    [exportMessageAsMarkdown],
  );

  // info 流式中的最后一条 assistant 使用平滑文本
  const messageForBubble = useMemo<YuanUIMessage>(
    () =>
      isLastAssistant && isStreaming
        ? { ...message, content: smoothedContent }
        : message,
    [message, isLastAssistant, isStreaming, smoothedContent],
  );

  // Phase 1: 确定消息进入动画变体
  const motionVariant = getMessageEnterMotionVariant({
    active: enteringMessageIds?.has(message.id) ?? false,
    role: message.role,
    messageStyle,
    isMultiSelectMode: isMultiSelect,
  });

  // Phase 2: 构建 BubbleContent 元素（用于 MessageFrame 的内容插槽）
  // info 从 footerActions 获取 onRegenerate 包装为 ErrorBlock 的 onRetry
  const { onRegenerate } = footerActions;
  const handleRetry = useMemo(() => {
    if (!onRegenerate) return undefined;
    return () => onRegenerate(messageForBubble);
  }, [onRegenerate, messageForBubble]);

  const bubbleContent = useMemo(() => {
    const bubbleContentRole: 'user' | 'assistant' =
      messageForBubble.role === 'user' ? 'user' : 'assistant';
    return (
      <MessageErrorBoundary>
        <BubbleContent
          parts={messageForBubble.parts}
          content={messageForBubble.content}
          isStreaming={isLastAssistant && isStreaming}
          role={bubbleContentRole}
          mentionedModels={messageForBubble.metadata?.mentionedModels ?? []}
          isPending={messageForBubble.metadata?.status === 'pending'}
          createdAt={messageForBubble.createdAt}
          showPlaceholder={showPlaceholder}
          onRetry={handleRetry}
        />
      </MessageErrorBoundary>
    );
  }, [messageForBubble, isStreaming, isLastAssistant, showPlaceholder, handleRetry]);

  // info 构建消息内容元素 — 根据 useMessageFrame 选择 XBubble 或 MessageFrame
  const content = useMemo(() => {
    if (useMessageFrame) {
      // Phase 2: MessageFrame 渲染路径
      return (
        <MessageFrame
          message={messageForBubble}
          actions={footerActions}
          isProcessing={isStreaming}
          isLastMessage={isLastAssistant}
          contentSlot={bubbleContent}
          menuBarProps={{
            onExportMarkdown: handleExportMarkdown,
            onExportMarkdownWithReasoning: handleExportMarkdownWithReasoning,
          }}
        />
      );
    }

    // info XBubble 渲染路径（默认）
    return (
      <XBubble
        message={messageForBubble}
        isStreaming={isLastAssistant && isStreaming}
        isLastAssistant={isLastAssistant}
        extraActions={extraActions}
        showPlaceholder={showPlaceholder}
        onExportMarkdown={handleExportMarkdown}
        onExportMarkdownWithReasoning={handleExportMarkdownWithReasoning}
        onNewBranch={footerActions.onNewBranch}
      />
    );
  }, [
    useMessageFrame,
    messageForBubble,
    footerActions,
    isStreaming,
    isLastAssistant,
    bubbleContent,
    extraActions,
    showPlaceholder,
    handleExportMarkdown,
    handleExportMarkdownWithReasoning,
  ]);

  // info 编辑模式渲染 MessageEditor（hook 调用后，不影响 hook 顺序）
  if (message.id === editingId) {
    return (
      <MessageEditor
        message={message}
        onSave={onSaveEdit ?? (async () => {})}
        onResend={onResendEdit ?? (async () => {})}
        onCancel={onCancelEdit ?? (() => {})}
      />
    );
  }

  // info 应用消息进入动画包装
  const contentWithMotion = motionVariant ? (
    <AnimatedMessageContainer $variant={motionVariant}>
      {content}
    </AnimatedMessageContainer>
  ) : (
    content
  );

  // info 多选模式包裹 Checkbox
  if (isMultiSelect) {
    return (
      <S.MultiSelectRow>
        <S.CheckboxWrap>
          <Checkbox
            checked={selectedIds.has(message.id)}
            onChange={() => onToggleSelection(message.id)}
          />
        </S.CheckboxWrap>
        <S.MultiSelectContent>{contentWithMotion}</S.MultiSelectContent>
      </S.MultiSelectRow>
    );
  }

  // info 正常模式直接返回内容（可能带动画包装）
  return contentWithMotion;
};