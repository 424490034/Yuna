/**
 * GroupChat 主页面样式
 * 页面级容器和布局样式，左右分栏布局
 * 柔和渐变+光效设计系统
 */
import styled, { keyframes } from 'styled-components';
import { Button } from 'antd';

/* 脉冲 glow 动画 */
const pulseGlow = keyframes`
  0%, 100% {
    opacity: 0.3;
    transform: translate(-50%, -50%) scale(1);
  }
  50% {
    opacity: 0.5;
    transform: translate(-50%, -50%) scale(1.1);
  }
`;

/* 页面容器（左右分栏） */
export const GroupChatWrapper = styled.div`
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  margin: -1.5rem;
  background: hsl(var(--background));
  overflow: hidden;
`;

/* 聊天区域容器 */
export const ChatAreaWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  position: relative;
  height: 100%;
  overflow: hidden;
`;

/* 聊天工具栏 */
export const ChatToolbar = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border-bottom: 1px solid hsl(var(--border));
  background: hsl(var(--card));
  flex-shrink: 0;
  backdrop-filter: blur(12px);
  z-index: 10;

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
      hsl(var(--primary) / 0.2) 50%,
      transparent 100%
    );
  }
`;

/* 工具栏按钮 */
export const ToolbarBtn = styled(Button)`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: hsl(var(--muted-foreground));
  font-size: 16px;
  cursor: pointer;
  overflow: hidden;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  /* 悬停光效 */
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--gradient-primary);
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }

  &:hover {
    background: hsl(var(--primary) / 0.1);
    color: hsl(var(--primary));
    box-shadow: var(--glow-primary-sm);

    &::before {
      opacity: 0.08;
    }
  }

  &:active {
    transform: scale(0.95);
  }
`;

/* 空聊天区域（未选择房间时） */
export const EmptyChatArea = styled.div`
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  font-size: 1.125rem;
  color: hsl(var(--muted-foreground));
  background: hsl(var(--background));

  /* 装饰性光晕 */
  &::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 60%;
    height: 60%;
    background: var(--gradient-glow);
    opacity: 0.4;
    animation: ${pulseGlow} 3s ease-in-out infinite;
    pointer-events: none;
  }

  /* 图标样式 */
  .empty-icon {
    font-size: 3rem;
    color: hsl(var(--primary) / 0.5);
    margin-bottom: 0.5rem;
  }

  p {
    margin: 0;
    text-align: center;
    max-width: 300px;
  }
`;
