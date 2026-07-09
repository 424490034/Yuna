/**
 * Chat 页面样式组件
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量（由 antd Design Token 动态设置）
 * CSS 变量格式: H S% L% (Tailwind 标准)
 * 使用方式: hsl(var(--var)) 或 hsl(var(--var) / alpha)
 */
import styled, { keyframes } from 'styled-components';
import {
  bounce,
  gradientShift,
  fadeIn,
} from '../../styles/animations';

/* 脉冲 glow 动画 - 保留局部定义（欢迎页伪元素居中效果） */
const pulseGlow = keyframes`
  0%, 100% {
    opacity: 0.4;
    transform: translateX(-50%) scale(1);
  }
  50% {
    opacity: 0.7;
    transform: translateX(-50%) scale(1.05);
  }
`;

/* 聊天页面外层行布局 - 包含消息区域和 ArtifactPanel */
export const ChatLayoutRow = styled.div`
  display: flex;
  flex-direction: row;
  height: 100%;
  overflow: hidden;
`;

/* 聊天容器 - flex column 布局，输入框固定底部 */
export const ChatContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: visible;
  margin: -1.5rem;
  transition: background-color 0.5s;
  background: hsl(var(--background));
`;

/* 消息列表容器 - flex:1 占据剩余空间，min-height:0 允许收缩滚动 */
export const MessagesContainer = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1rem;
`;

/* 回到底部按钮 */
export const ScrollToBottomButton = styled.button.attrs({ type: 'button' })`
  position: absolute;
  right: 1.5rem;
  bottom: 5.25rem;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 9999px;
  border: 1px solid hsl(var(--border) / 0.6);
  background: hsl(var(--card) / 0.95);
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  box-shadow: var(--shadow-primary);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  transition:
    transform var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    transform: translateY(-2px);
    color: hsl(var(--primary));
    border-color: hsl(var(--primary) / 0.35);
    box-shadow: var(--shadow-hover);
  }

  &:active {
    transform: scale(0.96);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* 消息跳转读屏提示 */
export const ScreenReaderOnly = styled.div`
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
`;

/* 消息内容容器 */
export const MessagesContent = styled.div`
  max-width: 56rem;
  margin: 0 auto;
  & > * + * {
    margin-top: 1rem;
  }
`;

/* 消息截断提示 */
export const TruncationNotice = styled.div`
  text-align: center;
  padding: 0.5rem 1rem;
  margin-bottom: 0.5rem;
  border-radius: 0.5rem;
  background: hsl(var(--muted) / 0.3);
  border: 1px solid hsl(var(--border) / 0.3);
  font-size: 12px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
`;

/* 历史分页操作区 */
export const HistoryLoadMoreContainer = styled.div`
  display: flex;
  justify-content: center;
  padding-top: 0.5rem;
`;

/* 历史分页按钮 */
export const HistoryLoadMoreButton = styled.button.attrs({ type: 'button' })`
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.875rem;
  border-radius: 9999px;
  border: 1px solid hsl(var(--border));
  background: hsl(var(--background) / 0.85);
  color: hsl(var(--muted-foreground));
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  box-shadow: var(--shadow-primary);
  transition:
    color var(--duration-normal) var(--ease-out),
    background-color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out);

  &:hover:not(:disabled) {
    color: hsl(var(--foreground));
    background: hsl(var(--muted) / 0.35);
    border-color: hsl(var(--primary) / 0.35);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

/* 欢迎页面容器 */
export const WelcomeContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  height: 100%;
  min-height: 400px;

  /* 欢迎页光晕装饰 */
  &::before {
    content: '';
    position: absolute;
    top: 20%;
    left: 50%;
    transform: translateX(-50%);
    width: 80%;
    height: 50%;
    background: var(--gradient-glow);
    pointer-events: none;
    opacity: 0.6;
    animation: ${pulseGlow} 3s ease-in-out infinite;
  }
`;

/* 欢迎标题 */
export const WelcomeTitle = styled.h1`
  position: relative;
  font-size: 3rem;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  font-weight: 400;
  letter-spacing: -0.025em;
  margin-bottom: 2rem;
  color: hsl(var(--foreground));
  background: var(--gradient-primary);
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-size: 200% 200%;
  animation: ${gradientShift} 4s ease infinite;

  @media (min-width: 768px) {
    font-size: 3.75rem;
  }
`;

/* 快捷操作容器 */
export const QuickActionsContainer = styled.div`
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.625rem;
  max-width: 32rem;
  width: 100%;
`;

/* 快捷操作按钮 */
export const QuickActionButton = styled.button`
  position: relative;
  padding: 0.5rem 1.25rem;
  border-radius: 9999px;
  border: 1px solid hsl(var(--border) / 0.5);
  font-size: 13px;
  font-weight: 500;
  background: hsl(var(--card));
  color: hsl(var(--foreground));
  cursor: pointer;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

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
    transform: translateY(-2px);
    box-shadow: var(--shadow-primary);
    border-color: hsl(var(--primary) / 0.3);

    &::before {
      opacity: 0.08;
    }
  }

  &:active {
    transform: scale(0.98);
  }
`;

/* 消息行容器 */
export const MessageRow = styled.div`
  display: flex;
  gap: 0.75rem;
  animation: ${fadeIn} 0.3s var(--ease-out);
`;

/* 头像容器 */
export const AvatarContainer = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  flex-shrink: 0;
  border-radius: 9999px;
  margin-top: 0.25rem;
  background: var(--gradient-primary);
  color: hsl(var(--primary-foreground));
  box-shadow: var(--shadow-primary);

  /* 头像光晕 */
  &::after {
    content: '';
    position: absolute;
    inset: -3px;
    border-radius: inherit;
    background: inherit;
    filter: blur(8px);
    opacity: 0.4;
    z-index: -1;
  }
`;

/* 消息气泡 */
export const MessageBubble = styled.div`
  position: relative;
  background: var(--gradient-card);
  color: hsl(var(--foreground));
  border-radius: 1rem;
  padding: 0.75rem 1rem;
  box-shadow: var(--shadow-primary);
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    transform: translateY(-1px);
    box-shadow: var(--shadow-hover);
  }
`;

/* 打字指示器容器 */
export const TypingDotsContainer = styled.div`
  display: flex;
  gap: 0.25rem;
`;

/* 打字点 */
export const TypingDot = styled.span<{ $delay: number }>`
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 9999px;
  background-color: hsl(var(--primary));
  animation: ${bounce} 1s ease-in-out infinite;
  animation-delay: ${(props) => props.$delay}ms;
  box-shadow: 0 0 8px hsl(var(--primary) / 0.5);
`;

/* 工具处理中容器 */
export const ActivityContent = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  color: hsl(var(--muted-foreground));
`;

/* 错误提示栏 */
export const ErrorBar = styled.div`
  padding: 0.5rem 1rem;
  background-color: hsl(var(--destructive) / 0.1);
  border-top: 1px solid hsl(var(--destructive) / 0.2);
`;

/* 错误内容容器 */
export const ErrorContent = styled.div`
  max-width: 56rem;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

/* 错误文本 */
export const ErrorText = styled.p`
  font-size: 0.875rem;
  color: hsl(var(--destructive));
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
`;

/* 关闭按钮 */
export const CloseButton = styled.button`
  font-size: 0.75rem;
  color: hsl(var(--destructive) / 0.6);
  text-decoration: underline;
  border: none;
  background: none;
  cursor: pointer;
  padding: 0;
  transition: color var(--duration-fast) var(--ease-smooth);

  &:hover {
    color: hsl(var(--destructive));
  }
`;

/* 加载遮罩 */
export const LoadingOverlay = styled.div`
  position: absolute;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: hsl(var(--background) / 0.3);
  backdrop-filter: blur(4px);
  border-radius: 0.75rem;
  pointer-events: auto;
`;

/* 加载容器 */
export const LoadingBox = styled.div`
  background: var(--gradient-card);
  box-shadow: var(--shadow-hover);
  border-radius: 9999px;
  padding: 0.625rem;
  border: 1px solid hsl(var(--border) / 0.5);
  animation: glow-pulse 2s ease-in-out infinite;
`;
