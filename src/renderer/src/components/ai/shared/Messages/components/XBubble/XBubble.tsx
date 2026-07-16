// info XBubble 组件 — 基于 @ant-design/x Bubble 封装的单条消息气泡
// info 支持用户消息（placement=end, variant=filled）和助手消息（placement=start, variant=borderless）
// info header 插槽展示模型名 + 时间戳 + Token 用量，footer 插槽展示 Actions 操作按钮
import React, { useCallback, useMemo } from 'react';
// Bubble 气泡组件
import { Bubble } from '@ant-design/x';
// 消息内容渲染组件（Think + ThoughtChain + SafeMarkdown + FileCard + SubagentBlock）
import { BubbleContent } from '../BubbleContent';
// XBubble Props 类型
import type { XBubbleProps } from './XBubble.types';
// 头部子组件
import { XBubbleHeader } from './XBubbleHeader';
// 底部子组件
import { XBubbleFooter } from './XBubbleFooter';
// 消息错误边界 - 包裹 BubbleContent 捕获渲染异常降级为错误卡片
import { MessageErrorBoundary } from '../ErrorBlock/MessageErrorBoundary';

// info XBubble 组件 — 消息气泡渲染
export const XBubble: React.FC<XBubbleProps> = ({
  message,
  isStreaming,
  isLastAssistant = false,
  extraActions,
  onCopy,
  onRegenerate,
  onTranslate,
  onEdit,
  onDelete,
  onNewBranch,
  onCustomAction,
  // Task 1: XBubbleFooter 增强回调
  onExport,
  onLike,
  onSplit,
  onPause,
  onModelSelect,
  liked,
}) => {
  // info 是否为用户消息
  const isUser = message.role === 'user';

  // info 根据 role 确定 placement 和 variant
  const placement = isUser ? 'end' : 'start';
  const variant = isUser ? 'filled' : 'borderless';

  // info BubbleContent role — system 当作 assistant 处理，避免不安全类型断言
  const bubbleContentRole: 'user' | 'assistant' = isUser ? 'user' : 'assistant';

  // info 提取 @mention 标签列表
  const mentionedModels = useMemo(
    () => message.metadata?.mentionedModels ?? [],
    [message.metadata],
  );

  // info contentRender - 委托给 BubbleContent 组件渲染消息内容，用 MessageErrorBoundary 包裹捕获渲染异常
  const contentRender = useCallback(
    () => {
      return (
        <MessageErrorBoundary>
          <BubbleContent
            parts={message.parts}
            content={message.content}
            isStreaming={isStreaming}
            role={bubbleContentRole}
            mentionedModels={mentionedModels}
            // Task 7: 传递 pending 态（文件附件骨架屏）
            isPending={message.metadata?.status === 'pending'}
            createdAt={message.createdAt}
          />
        </MessageErrorBoundary>
      );
    },
    [message.parts, message.content, bubbleContentRole, isStreaming, mentionedModels, message.metadata?.status],
  );

  // info header — 仅 assistant 消息显示头部（模型名 + 时间戳 + Token）
  const header = useMemo(() => {
    if (isUser) return undefined;
    return <XBubbleHeader message={message} />;
  }, [isUser, message]);

  // info footer — assistant 仅最后一条显示，user 始终显示
  const footer = useMemo(() => {
    if (!isUser && !isLastAssistant) return undefined;
    return (
      <XBubbleFooter
        message={message}
        isLastAssistant={isLastAssistant}
        extraActions={extraActions}
        onCopy={onCopy}
        onRegenerate={onRegenerate}
        onTranslate={onTranslate}
        onEdit={onEdit}
        onDelete={onDelete}
        onNewBranch={onNewBranch}
        onCustomAction={onCustomAction}
        // Task 1: 传递 XBubbleFooter 增强回调
        onExport={onExport}
        onLike={onLike}
        onSplit={onSplit}
        onPause={onPause}
        onModelSelect={onModelSelect}
        liked={liked}
      />
    );
  }, [isUser, isLastAssistant, message, extraActions, onCopy, onRegenerate, onTranslate, onEdit, onDelete, onNewBranch, onCustomAction, onExport, onLike, onSplit, onPause, onModelSelect, liked]);

  // info aria-label 生成 - 用户/助手消息区分
  const ariaLabel = isUser ? '用户消息' : 'AI 助手消息';

  return (
    <Bubble
      content={message.content}
      placement={placement}
      variant={variant}
      header={header}
      footer={footer}
      contentRender={contentRender}
      role="article"
      aria-label={ariaLabel}
    />
  );
};
