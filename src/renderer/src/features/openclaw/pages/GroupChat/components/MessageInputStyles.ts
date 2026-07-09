/**
 * 消息输入组件样式
 * 仿造Botgroup.chat的ChatInput组件
 * 柔和渐变+光效设计系统
 */
import styled, { keyframes } from 'styled-components';

/* 脉冲动画 */
const pulseAnimation = keyframes`
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.5; transform: scale(0.8); }
`;

/* 输入区域容器 */
export const InputWrapper = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 12px 16px;
  border-top: 1px solid hsl(var(--border));
  background: hsl(var(--card));
  transition: background var(--duration-normal) var(--ease-out);

  /* 顶部光效 */
  &::before {
    content: '';
    position: absolute;
    top: 0;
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

/* 回复预览条 */
export const ReplyPreview = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  margin-bottom: 8px;
  background: hsl(var(--primary) / 0.06);
  border-radius: 8px;
  border-left: 3px solid hsl(var(--primary));
  transition: all var(--duration-normal) var(--ease-out);
`;

/* 回复预览文本 */
export const ReplyPreviewText = styled.span`
  flex: 1;
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 取消回复按钮 */
export const CancelReplyBtn = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  flex-shrink: 0;
  transition: color var(--duration-normal) var(--ease-out);

  &:hover {
    color: hsl(var(--destructive));
  }
`;

/* 输入行 */
export const InputRow = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 8px;
`;

/* 文本输入框容器 */
export const TextAreaWrapper = styled.div`
  flex: 1;
  position: relative;
`;

/* 文本输入框 */
export const MessageTextArea = styled.textarea`
  width: 100%;
  min-height: 40px;
  max-height: 120px;
  padding: 8px 12px;
  border: 1px solid hsl(var(--border));
  border-radius: 10px;
  font-size: 0.9375rem;
  color: hsl(var(--foreground));
  background: hsl(var(--background));
  resize: none;
  outline: none;
  font-family: inherit;
  line-height: 1.5;
  box-sizing: border-box;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    background var(--duration-normal) var(--ease-out);

  &:focus {
    border-color: hsl(var(--primary));
    box-shadow: 0 0 0 3px hsl(var(--primary) / 0.1);
    background: hsl(var(--card));
  }

  &::placeholder {
    color: hsl(var(--muted-foreground));
  }
`;

/* 发送按钮 */
export const SendButton = styled.button<{ $disabled: boolean }>`
  position: relative;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 10px;
  background: ${(p) =>
    p.$disabled
      ? 'hsl(var(--muted))'
      : 'var(--gradient-primary)'};
  color: ${(p) =>
    p.$disabled
      ? 'hsl(var(--muted-foreground))'
      : 'hsl(var(--primary-foreground))'};
  cursor: ${(p) => (p.$disabled ? 'not-allowed' : 'pointer')};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  flex-shrink: 0;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    opacity var(--duration-normal) var(--ease-out);

  /* 悬停光效 */
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      135deg,
      hsl(var(--primary) / 0.3) 0%,
      transparent 100%
    );
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }

  &:hover:not(:disabled) {
    transform: translateY(-2px);
    box-shadow: var(--shadow-primary);

    &::before {
      opacity: 1;
    }
  }

  &:active:not(:disabled) {
    transform: scale(0.95);
  }
`;

/* 字数统计 */
export const CharCount = styled.span<{ $overLimit: boolean }>`
  font-size: 0.75rem;
  color: ${(p) =>
    p.$overLimit
      ? 'hsl(var(--destructive))'
      : 'hsl(var(--muted-foreground))'};
  text-align: right;
  margin-top: 4px;
`;

/* 底部提示行 */
export const InputFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4px;
`;

/* 快捷键提示 */
export const ShortcutHint = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
`;

/* 流式响应中提示 */
export const StreamingHint = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--primary));
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 500;
`;

/* 流式响应中脉冲点 */
export const StreamingDot = styled.span`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: hsl(var(--primary));
  animation: ${pulseAnimation} 1.5s ease-in-out infinite;
  box-shadow: 0 0 6px hsl(var(--primary) / 0.5);
`;
