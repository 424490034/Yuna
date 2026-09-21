// info XBubble 组件 — 基于 @ant-design/x Bubble 封装的单条消息气泡
// info 采用气泡聊天框风格：用户消息靠右显示（蓝色填充气泡），助手消息靠左显示（白色卡片气泡）
// info 底部操作栏（XBubbleFooter）渲染在 Bubble 内部（通过 footer 插槽）
// info 气泡样式通过 variant + shape + styles 组合控制
// info 样式源自 @ant-design/x Bubble 源码复刻（Bubble.js:120-121 确认 styles.content 支持）
// info 操作回调通过 XBubbleFooterActionContext 传递，不再通过 props 层层传递
import React, { useCallback, useMemo } from 'react';
// Bubble 气泡组件
import { Bubble } from '@ant-design/x';
// 头像图标
import { UserOutlined, RobotOutlined } from '@ant-design/icons';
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
// 操作回调 Context（获取 onRegenerate 用于 ErrorBlock 重试）
import { useXBubbleFooterActions } from './XBubbleFooterActionContext';
// 样式组件
import {
  MessageRow,
  UserAvatar,
  AssistantAvatar,
  BubbleContentRow,
  BubbleWrapper,
} from './XBubble.styles';

// info XBubble 组件 — 消息气泡渲染
export const XBubble: React.FC<XBubbleProps> = ({
  message,
  isStreaming,
  isLastAssistant = false,
  extraActions,
  onNewBranch,
  showPlaceholder,
  onExportMarkdown,
  onExportMarkdownWithReasoning,
}) => {
  // info 是否为用户消息
  const isUser = message.role === 'user';

  // info 从 Context 获取 onRegenerate，包装为 ErrorBlock 的 onRetry
  const { onRegenerate } = useXBubbleFooterActions();
  const handleRetry = useMemo(() => {
    if (!onRegenerate) return undefined;
    return () => onRegenerate(message);
  }, [onRegenerate, message]);

  // info 根据 role 确定 placement 和 variant
  const placement = isUser ? 'end' : 'start';
  // info 使用 variant + shape + styles 组合实现气泡聊天框风格
  // info 基于 @ant-design/x Bubble 源码分析（Bubble.js 第 120-121 行确认 styles 支持 content key）
  // info user：filled 填充色 + corner 形状（右指向气泡，左上角为"嘴"）
  // info assistant：outlined 边框 + corner 形状（左指向气泡，右上角为"嘴"）
  const variant = isUser ? 'filled' : 'outlined';
  const shape = 'corner';

  // info 气泡样式 — 通过 Bubble 的 styles prop 控制内容区样式
  // info 源码确认 styles.content 被合并到内容 div 的 inline style（Bubble.js:120-121）
  // info 用户消息：主色蓝底 + 白字，辨识度高；助手消息：卡片背景 + 可见边框 + 阴影增加层次感
  // info avatar 插槽添加 flex-shrink:0 防止 flex 容器收缩头像
  // info --primary 由 AiSharedThemeProvider 注入为完整颜色值，直接用 var() 引用
  const bubbleStyles = useMemo(() => {
    const avatarStyle: React.CSSProperties = {
      display: 'flex',
      flexShrink: 0,
    };
    if (isUser) {
      return {
        content: {
          backgroundColor: 'var(--primary)',
          color: '#ffffff',
          padding: '10px 14px',
          boxShadow: '0 2px 6px var(--shadow-color)',
        } as React.CSSProperties,
        avatar: avatarStyle,
      };
    }
    return {
      content: {
        backgroundColor: 'var(--card)',
        border: '1px solid var(--border)',
        padding: '10px 14px',
        boxShadow: '0 2px 8px var(--shadow-color)',
      } as React.CSSProperties,
      avatar: avatarStyle,
    };
  }, [isUser]);

  // info 头像 — 用户消息显示蓝色圆形用户图标，助手消息显示灰色圆形机器人图标
  const avatar = useMemo(() => {
    if (isUser) {
      return (
        <UserAvatar>
          <UserOutlined />
        </UserAvatar>
      );
    }
    return (
      <AssistantAvatar>
        <RobotOutlined />
      </AssistantAvatar>
    );
  }, [isUser]);

  // info BubbleContent role — system 当作 assistant 处理，避免不安全类型断言
  const bubbleContentRole: 'user' | 'assistant' = isUser ? 'user' : 'assistant';

  // info 提取 @mention 标签列表
  const mentionedModels = useMemo(
    () => message.metadata?.mentionedModels ?? [],
    [message.metadata],
  );

  // info contentRender - 委托给 BubbleContent 组件渲染消息内容，用 MessageErrorBoundary 包裹捕获渲染异常
  // info showPlaceholder 在最后一条 assistant 流式无内容时显示骨架屏（在 BubbleContent 内部渲染）
  const contentRender = useCallback(() => {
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
          showPlaceholder={showPlaceholder}
          onRetry={handleRetry}
        />
      </MessageErrorBoundary>
    );
  }, [
    message.parts,
    message.content,
    message.metadata?.status,
    message.createdAt,
    isStreaming,
    bubbleContentRole,
    mentionedModels,
    showPlaceholder,
    handleRetry,
  ]);

  // info header — 仅 assistant 消息显示头部（模型名 + 时间戳 + Token）
  const header = useMemo(() => {
    if (isUser) return undefined;
    return <XBubbleHeader message={message} />;
  }, [isUser, message]);

  // info footer — assistant 仅最后一条显示，user 始终显示
  // info 渲染在 Bubble 组件内部的 footer 插槽中
  // info 操作回调通过 XBubbleFooterActionContext 获取
  const footer = useMemo(() => {
    if (!isUser && !isLastAssistant) return undefined;
    return (
      <XBubbleFooter
        message={message}
        isLastAssistant={isLastAssistant}
        extraActions={extraActions}
        onNewBranch={onNewBranch}
        onExportMarkdown={onExportMarkdown}
        onExportMarkdownWithReasoning={onExportMarkdownWithReasoning}
      />
    );
  }, [isUser, isLastAssistant, message, extraActions, onNewBranch, onExportMarkdown, onExportMarkdownWithReasoning]);

  // info aria-label 生成 - 用户/助手消息区分
  const ariaLabel = isUser ? '用户消息' : 'AI 助手消息';

  return (
    <MessageRow $placement={placement}>
      <BubbleContentRow>
        <BubbleWrapper>
          <Bubble
            content={message.content}
            placement={placement}
            variant={variant}
            shape={shape}
            avatar={avatar}
            header={header}
            footer={footer}
            contentRender={contentRender}
            styles={bubbleStyles}
            role="article"
            aria-label={ariaLabel}
          />
        </BubbleWrapper>
      </BubbleContentRow>
    </MessageRow>
  );
};
