/**
 * 聊天视图样式
 * 包含消息列表、加载更多、空状态等
 * 柔和渐变+光效设计系统
 */
import styled, { keyframes } from 'styled-components';

/* 淡入动画 */
const fadeIn = keyframes`
  0% {
    opacity: 0;
  }
  100% {
    opacity: 1;
  }
`;

/* 聊天视图容器 */
export const ChatViewWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
`;

/* 消息列表滚动区域 */
export const MessageListScroll = styled.div`
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 8px 0;
  animation: ${fadeIn} 0.3s var(--ease-out);

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-thumb {
    background: hsl(var(--border));
    border-radius: 3px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: hsl(var(--muted-foreground));
  }
`;

/* 加载中提示 */
export const LoadingHint = styled.div`
  text-align: center;
  padding: 8px 0;
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
`;

/* 空状态容器 */
export const EmptyChatState = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 12px;
`;

/* 空状态图标 */
export const EmptyChatIcon = styled.div`
  font-size: 48px;
  color: hsl(var(--primary) / 0.4);
  animation: ${fadeIn} 0.5s var(--ease-out);
`;

/* 空状态文本 */
export const EmptyChatText = styled.div`
  font-size: 1rem;
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/* 空状态子文本 */
export const EmptyChatSubText = styled.div`
  font-size: 0.875rem;
  color: hsl(var(--muted-foreground));
  opacity: 0.8;
`;

/* 日期分隔线 */
export const DateDivider = styled.div`
  display: flex;
  align-items: center;
  padding: 12px 16px;
  gap: 12px;
`;

/* 日期分隔线文本 */
export const DateDividerText = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  white-space: nowrap;
  font-weight: 500;
`;

/* 日期分隔线横线 */
export const DateDividerLine = styled.div`
  flex: 1;
  height: 1px;
  background: linear-gradient(
    90deg,
    hsl(var(--border)) 0%,
    transparent 100%
  );
`;

/* 聊天头部 */
export const ChatHeader = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  border-bottom: 1px solid hsl(var(--border));
  flex-shrink: 0;
  background: hsl(var(--card));

  &::after {
    content: '';
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent 0%,
      hsl(var(--primary) / 0.15) 50%,
      transparent 100%
    );
  }
`;

/* 聊天头部标题 */
export const ChatHeaderTitle = styled.span`
  font-size: 1rem;
  font-weight: 600;
  color: hsl(var(--foreground));
`;

/* 聊天头部操作区 */
export const ChatHeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 滚动到底部按钮 */
export const ScrollToBottomBtn = styled.div`
  position: absolute;
  bottom: 80px;
  right: 24px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: var(--shadow-primary);
  z-index: 10;
  font-size: 14px;
  color: hsl(var(--muted-foreground));
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    background-color var(--duration-normal) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.08);
    transform: translateY(-2px);
    box-shadow: var(--shadow-hover);
  }

  &:active {
    transform: scale(0.95);
  }
`;
