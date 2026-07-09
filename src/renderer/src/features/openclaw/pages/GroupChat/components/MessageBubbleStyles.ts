/**
 * 消息气泡样式
 * 仿造Botgroup.chat的ChatBubble组件设计
 * 柔和渐变+光效设计系统
 */
import styled, { keyframes } from 'styled-components';

/* 脉冲动画 */
const pulseAnimation = keyframes`
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
`;

/* 消息气泡容器 */
export const BubbleWrapper = styled.div<{ $isUser: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 8px 16px;
  width: 100%;
  box-sizing: border-box;
  transition: transform var(--duration-normal) var(--ease-out);

  &:hover {
    transform: translateY(-1px);
  }
`;

/* 消息头部（头像+名称+时间） */
export const BubbleHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
`;

/* 发送者头像 */
export const SenderAvatar = styled.div<{ $bgColor: string }>`
  position: relative;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: ${(p) => p.$bgColor};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.875rem;
  flex-shrink: 0;
  box-shadow: var(--shadow-primary);

  /* 头像光晕 */
  &::after {
    content: '';
    position: absolute;
    inset: -3px;
    border-radius: inherit;
    background: inherit;
    filter: blur(6px);
    opacity: 0.3;
    z-index: -1;
  }
`;

/* 发送者名称 */
export const SenderName = styled.span<{ $color: string }>`
  font-size: 0.75rem;
  font-weight: 600;
  color: ${(p) => p.$color};
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 消息时间 */
export const MessageTime = styled.span`
  font-size: 0.625rem;
  color: hsl(var(--muted-foreground));
`;

/* 消息内容区域 */
export const BubbleContent = styled.div<{ $isUser: boolean }>`
  position: relative;
  margin-left: 36px;
  max-width: 80%;
  padding: 10px 14px;
  border-radius: 16px;
  background: ${(p) =>
    p.$isUser ? 'var(--gradient-primary)' : 'var(--gradient-card)'};
  color: ${(p) =>
    p.$isUser ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground))'};
  font-size: 0.9375rem;
  line-height: 1.6;
  word-break: break-word;
  box-shadow: ${(p) =>
    p.$isUser ? 'var(--shadow-primary)' : 'var(--shadow-glow)'};

  /* 右上角色块光晕（仅非用户消息） */
  ${(p) =>
    !p.$isUser &&
    `
    &::before {
      content: '';
      position: absolute;
      top: -20%;
      right: -10%;
      width: 50%;
      height: 60%;
      background: radial-gradient(
        ellipse at center,
        hsl(var(--primary) / 0.08) 0%,
        transparent 70%
      );
      pointer-events: none;
      opacity: 0.8;
      border-radius: inherit;
    }
  `}

  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-hover);
  }
`;

/* 文本内容 */
export const TextContent = styled.div`
  white-space: pre-wrap;
`;

/* 代码块容器 */
export const CodeBlockWrapper = styled.div`
  margin: 8px 0;
  border-radius: 10px;
  overflow: hidden;
  background: hsl(var(--background));
  border: 1px solid hsl(var(--border) / 0.5);
  box-shadow: var(--shadow-glow);
`;

/* 代码块头部 */
export const CodeBlockHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background: hsl(var(--muted));
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  border-bottom: 1px solid hsl(var(--border) / 0.3);
`;

/* 代码块内容 */
export const CodeBlockContent = styled.pre`
  margin: 0;
  padding: 12px;
  overflow-x: auto;
  font-size: 0.8125rem;
  line-height: 1.5;
  font-family: 'Consolas', 'Monaco', monospace;
  color: hsl(var(--foreground));
`;

/* 思考过程容器 */
export const ThinkingWrapper = styled.div<{ $expanded: boolean }>`
  margin: 4px 0;
  border-radius: 10px;
  border: 1px dashed hsl(var(--border));
  overflow: hidden;
  background: hsl(var(--muted) / 0.3);
  transition: all var(--duration-normal) var(--ease-smooth);
`;

/* 思考过程头部 */
export const ThinkingHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  cursor: pointer;
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  user-select: none;
  transition: color var(--duration-normal) var(--ease-out);

  &:hover {
    color: hsl(var(--primary));
  }
`;

/* 思考过程内容 */
export const ThinkingContent = styled.div<{ $expanded: boolean }>`
  padding: ${(p) => (p.$expanded ? '8px 12px' : '0 12px')};
  max-height: ${(p) => (p.$expanded ? '300px' : '0')};
  overflow: auto;
  font-size: 0.8125rem;
  color: hsl(var(--muted-foreground));
  transition: all var(--duration-normal) var(--ease-smooth);
`;

/* 工具调用容器 */
export const ToolUseWrapper = styled.div`
  margin: 6px 0;
  padding: 8px 12px;
  border-radius: 10px;
  background: hsl(var(--primary) / 0.06);
  border: 1px solid hsl(var(--primary) / 0.15);
  transition: all var(--duration-normal) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.1);
    border-color: hsl(var(--primary) / 0.25);
  }
`;

/* 工具名称 */
export const ToolName = styled.span`
  font-size: 0.75rem;
  font-weight: 600;
  color: hsl(var(--primary));
`;

/* 工具输出 */
export const ToolOutput = styled.div`
  margin-top: 4px;
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  max-height: 100px;
  overflow: auto;
`;

/* 流式指示器 */
export const StreamingIndicator = styled.div`
  display: inline-block;
  width: 6px;
  height: 14px;
  background: hsl(var(--primary));
  margin-left: 2px;
  animation: ${pulseAnimation} 1s ease-in-out infinite;
  vertical-align: middle;
  border-radius: 2px;
  box-shadow: 0 0 8px hsl(var(--primary) / 0.5);
`;

/* 回复引用 */
export const ReplyQuote = styled.div`
  margin-bottom: 6px;
  padding: 4px 8px;
  border-left: 3px solid hsl(var(--primary));
  background: hsl(var(--primary) / 0.06);
  border-radius: 0 6px 6px 0;
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  transition: all var(--duration-normal) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.1);
    border-left-color: hsl(var(--primary) / 0.7);
  }
`;

/* 消息状态标签 */
export const StatusTag = styled.span<{ $color: string }>`
  font-size: 0.625rem;
  color: ${(p) => p.$color};
  margin-left: 8px;
  font-weight: 500;
`;

/* 失败重试按钮 */
export const RetryButton = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--primary));
  cursor: pointer;
  margin-left: 8px;
  font-weight: 500;
  transition: all var(--duration-normal) var(--ease-out);

  &:hover {
    text-decoration: underline;
    color: hsl(var(--primary) / 0.8);
  }
`;
