// info MessageFrame — 统一消息容器组件
// info 在现有 XBubble 基础上提供更灵活的 Slot 模式

import React, { useMemo } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { MessageHeader } from './MessageHeader';
import { MessageMenuBar } from './MessageMenuBar';
import type { MessageMenuBarProps } from './MessageMenuBar';
import type { YuanUIMessage } from '../../../types/message';
import type { XBubbleFooterActions } from '../XBubble/XBubbleFooterActionContext';

// info 消息容器
const FrameContainer = styled.div<{ $role: string }>`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 12px;
  max-width: 100%;

  /* info 用户消息靠右显示 */
  ${({ $role }) =>
    $role === 'user'
      ? `
    align-items: flex-end;
  `
      : `
    align-items: flex-start;
  `}
`;

// info 气泡容器
const BubbleContainer = styled.div<{ $role: string }>`
  max-width: 85%;
  border-radius: 12px;
  padding: 8px 12px;

  ${({ $role }) =>
    $role === 'user'
      ? `
    background: var(--primary);
    color: var(--text-on-primary);
    border-bottom-right-radius: 4px;
  `
      : `
    background: var(--card);
    border: 0.5px solid var(--border-color);
    border-bottom-left-radius: 4px;
  `}
`;

// info 内容区域
const ContentArea = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
  line-height: 1.6;
  word-break: break-word;
  white-space: pre-wrap;
`;

// info 菜单栏容器
const MenuBarWrap = styled.div`
  margin-top: 4px;
`;

// info MessageFrame Props
export interface MessageFrameProps {
  /** 消息数据 */
  message: YuanUIMessage;
  /** 操作回调 */
  actions: XBubbleFooterActions;
  /** 是否流式处理中 */
  isProcessing?: boolean;
  /** 是否为最后一条消息 */
  isLastMessage?: boolean;
  /** 是否显示模型标识 */
  showModelIdentity?: boolean;
  /** 自定义内容（替代默认的文本渲染） */
  contentSlot?: React.ReactNode;
  /** 编辑模式标识 */
  editingId?: string | null;
  /** 自定义菜单栏 props */
  menuBarProps?: Partial<MessageMenuBarProps>;
  /** 子元素（用于自定义内容区域） */
  children?: React.ReactNode;
}

/**
 * MessageFrame — 统一消息容器组件。
 *
 * 提供标准化的消息展示结构：
 * - Header：头像、用户名、模型名、时间戳
 * - Content：消息主体内容
 * - MenuBar：操作按钮栏
 *
 * 采用 Slot 模式，支持自定义内容区域。
 */
export const MessageFrame: React.FC<MessageFrameProps> = ({
  message,
  actions,
  isProcessing = false,
  isLastMessage = false,
  showModelIdentity = false,
  contentSlot,
  menuBarProps,
  children,
}) => {
  // info 渲染气泡内容
  const content = useMemo(() => {
    if (children) return children;
    if (contentSlot) return contentSlot;
    return <ContentArea>{message.content}</ContentArea>;
  }, [children, contentSlot, message.content]);

  // info 构建菜单栏
  const menuBar = useMemo(() => {
    if (message.role === 'system') return null;
    return (
      <MenuBarWrap>
        <MessageMenuBar
          message={message}
          actions={actions}
          isProcessing={isProcessing}
          isLastMessage={isLastMessage}
          {...menuBarProps}
        />
      </MenuBarWrap>
    );
  }, [message, actions, isProcessing, isLastMessage, menuBarProps]);

  return (
    <FrameContainer $role={message.role}>
      <BubbleContainer $role={message.role}>
        <MessageHeader
          message={message}
          showModelIdentity={showModelIdentity}
          contentSlot={content}
          footerSlot={menuBar}
        />
      </BubbleContainer>
    </FrameContainer>
  );
};
