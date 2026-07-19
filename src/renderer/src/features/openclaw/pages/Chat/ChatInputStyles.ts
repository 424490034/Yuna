/**
 * ChatInput 组件样式
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css, keyframes } from 'styled-components';

/* 滑入动画 */
const slideInTop = keyframes`
  0% {
    opacity: 0;
    transform: translateY(8px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
`;

/* 脉冲动画 */
const pulseGlow = keyframes`
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.5;
  }
`;

/* 输入区域容器 - flex-shrink:0 固定在底部不被压缩 */
export const InputContainer = styled.div<{ $isEmpty: boolean }>`
  flex-shrink: 0;
  padding: 1rem 1rem 1.5rem;
  width: 100%;
  margin: 0 auto;
  transition: max-width 0.3s;
  max-width: ${({ $isEmpty }) => ($isEmpty ? '48rem' : '56rem')};
`;

/* 输入框包装器 */
export const InputWrapper = styled.div<{ $dragOver: boolean }>`
  position: relative;
  z-index: 20;
  background-color: hsl(var(--card));
  border-radius: 28px;
  border: 1px solid
    ${({ $dragOver }) =>
      $dragOver ? 'hsl(var(--primary))' : 'hsl(var(--border) / 0.5)'};
  padding: 0.375rem;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  ${({ $dragOver }) =>
    $dragOver &&
    css`
      border-color: hsl(var(--primary));
      box-shadow:
        0 0 0 1px hsl(var(--primary)),
        var(--glow-primary);
    `}

  /* Focus glow 效果 */
  &:focus-within {
    border-color: hsl(var(--primary) / 0.5);
    box-shadow: var(--glow-primary);
    transform: translateY(-1px);
  }
`;

/* 附件列表容器 */
export const AttachmentsList = styled.div`
  display: flex;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  flex-wrap: wrap;
`;

/* 目标标签容器 */
export const TargetTagContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.625rem 0.25rem 0.625rem;
`;

export const TargetTagLabel = styled.span`
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: hsl(var(--muted-foreground));
`;

/* 目标标签按钮 */
export const TargetTagButton = styled.button`
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: 9999px;
  border: 1px solid hsl(var(--primary) / 0.3);
  background: linear-gradient(
    135deg,
    hsl(var(--primary) / 0.08) 0%,
    hsl(var(--primary) / 0.03) 100%
  );
  padding: 0.25rem 0.75rem;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--primary));
  cursor: pointer;
  overflow: hidden;
  transition:
    background var(--duration-normal) var(--ease-out),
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
    background: linear-gradient(
      135deg,
      hsl(var(--primary) / 0.15) 0%,
      hsl(var(--primary) / 0.08) 100%
    );
    box-shadow: var(--shadow-primary);

    &::before {
      opacity: 0.1;
    }
  }

  &:active {
    transform: scale(0.98);
  }
`;

/* 输入行容器 */
export const InputRow = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 0.375rem;
`;

/* 文本区域容器 */
export const TextareaContainer = styled.div`
  flex: 1;
  position: relative;
`;

/* 按钮基础样式 */
export const IconButton = styled.button<{ $active?: boolean }>`
  flex-shrink: 0;
  height: 2.5rem;
  width: 2.5rem;
  border-radius: 9999px;
  border: none;
  background-color: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover:not(:disabled) {
    background-color: hsl(var(--primary) / 0.1);
    color: hsl(var(--primary));
  }

  &:active:not(:disabled) {
    transform: scale(0.95);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  ${({ $active }) =>
    $active &&
    css`
      background-color: hsl(var(--primary) / 0.15);
      color: hsl(var(--primary));
      box-shadow: var(--glow-primary-sm);

      &:hover:not(:disabled) {
        background-color: hsl(var(--primary) / 0.25);
        box-shadow: var(--glow-primary);
      }
    `}
`;

/* 发送按钮 */
export const SendButton = styled.button<{ $canSend: boolean }>`
  flex-shrink: 0;
  height: 2.5rem;
  width: 2.5rem;
  border-radius: 9999px;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: hidden;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  /* 渐变背景 */
  ${({ $canSend }) =>
    $canSend
      ? css`
          background: var(--gradient-primary);
          color: hsl(var(--primary-foreground));
          box-shadow: var(--shadow-primary);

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
            box-shadow: var(--shadow-hover);
            transform: translateY(-2px);

            &::before {
              opacity: 1;
            }
          }

          &:active:not(:disabled) {
            transform: scale(0.95);
          }
        `
      : css`
          background-color: transparent;
          color: hsl(var(--muted-foreground));

          &:hover:not(:disabled) {
            background-color: hsl(var(--muted));
          }
        `}

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/* Agent 选择器下拉菜单 */
export const AgentPickerDropdown = styled.div`
  position: absolute;
  left: 0;
  bottom: 100%;
  z-index: 20;
  margin-bottom: 0.5rem;
  width: 18rem;
  overflow: hidden;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--glass-bg));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  padding: 0.375rem;
  box-shadow: var(--glass-shadow);
  animation: ${slideInTop} 0.25s var(--ease-out);
`;

/* Agent 选择器标题 */
export const AgentPickerTitle = styled.div`
  padding: 0.5rem 0.75rem;
  font-size: 11px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
`;

/* Agent 列表容器 */
export const AgentListContainer = styled.div`
  max-height: 16rem;
  overflow-y: auto;
`;

/* Agent 选择项 */
export const AgentPickerItemButton = styled.button<{ $selected: boolean }>`
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: flex-start;
  border-radius: 0.75rem;
  padding: 0.5rem 0.75rem;
  text-align: left;
  border: 1px solid transparent;
  background: none;
  cursor: pointer;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  ${({ $selected }) =>
    $selected
      ? css`
          background: hsl(var(--primary) / 0.14);
          border-color: hsl(var(--primary) / 0.4);
          box-shadow: 0 0 0 1px hsl(var(--primary) / 0.12);
        `
      : css`
          &:hover {
            background: hsl(var(--primary) / 0.08);
          }
        `}
`;

/* Agent 名称 */
export const AgentName = styled.span`
  font-size: 14px;
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/* Agent 模型 */
export const AgentModel = styled.span`
  font-size: 11px;
  color: hsl(var(--muted-foreground));
`;

/* 状态栏 */
export const StatusBar = styled.div`
  margin-top: 0.625rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 11px;
  color: hsl(var(--muted-foreground));
  padding: 0 1rem;
`;

/* 状态指示器容器 */
export const StatusIndicator = styled.div`
  display: flex;
  align-items: center;
  gap: 0.375rem;
`;

/* 状态点 */
export const StatusDot = styled.div<{ $running: boolean }>`
  position: relative;
  width: 0.375rem;
  height: 0.375rem;
  border-radius: 9999px;
  background-color: ${({ $running }) =>
    $running ? 'hsl(var(--success))' : 'hsl(var(--destructive))'};

  /* 状态脉冲光效 */
  ${({ $running }) =>
    $running &&
    css`
      &::after {
        content: '';
        position: absolute;
        inset: -2px;
        border-radius: inherit;
        background: inherit;
        animation: ${pulseGlow} 1.5s ease-in-out infinite;
      }
    `}
`;

/* 附件预览容器 */
export const AttachmentPreviewContainer = styled.div`
  position: relative;
  border-radius: 0.5rem;
  overflow: hidden;
  border: 1px solid hsl(var(--border) / 0.5);
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);

    .remove-button {
      opacity: 1;
    }
  }
`;

/* 图片预览 */
export const ImagePreview = styled.div`
  width: 4rem;
  height: 4rem;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
`;

/* 文件预览 */
export const FilePreview = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  background: hsl(var(--muted));
  max-width: 200px;
`;

/* 文件信息 */
export const FileInfo = styled.div`
  min-width: 0;
  overflow: hidden;
`;

/* 文件名 */
export const FileName = styled.p`
  font-size: 0.75rem;
  font-weight: 500;
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 文件大小 */
export const FileSize = styled.p`
  font-size: 10px;
  color: hsl(var(--muted-foreground));
  margin: 0;
`;

/* 遮罩层 */
export const Overlay = styled.div<{ $type: 'loading' | 'error' }>`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;

  ${({ $type }) =>
    $type === 'loading'
      ? css`
          background-color: hsl(var(--background) / 0.72);
          color: hsl(var(--foreground));
        `
      : css`
          background-color: hsl(var(--destructive) / 0.2);
        `}
`;

/* 错误文本 */
export const ErrorText = styled.span`
  font-size: 10px;
  color: hsl(var(--destructive));
  font-weight: 500;
  padding: 0 0.25rem;
`;

/* 移除按钮 */
export const RemoveButton = styled.button`
  position: absolute;
  top: -0.25rem;
  right: -0.25rem;
  background-color: hsl(var(--destructive));
  color: hsl(var(--destructive-foreground));
  border-radius: 9999px;
  padding: 0.125rem;
  border: none;
  cursor: pointer;
  opacity: 0;
  transition:
    opacity var(--duration-fast) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  &:hover {
    transform: scale(1.1);
  }

  &:active {
    transform: scale(0.95);
  }
`;

/* Slash 命令菜单容器 */
export const SlashMenuContainer = styled.div`
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  z-index: 30;
  min-width: 240px;
  max-width: 360px;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--popover));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);
  padding: 0.25rem;
  animation: ${slideInTop} 0.15s var(--ease-out);
`;

/* Slash 命令项按钮 */
export const SlashMenuItem = styled.button<{ $active: boolean }>`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.75rem;
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  font-size: 13px;
  color: hsl(var(--foreground));
  transition: background-color 0.15s;

  &:hover {
    background-color: hsl(var(--accent));
  }

  ${({ $active }) =>
    $active &&
    css`
      background: hsl(var(--primary) / 0.1);
      color: hsl(var(--primary));
      font-weight: 500;
    `}
`;

/* Slash 命令名称 */
export const SlashCommandName = styled.span`
  font-weight: 600;
  font-family: var(--font-mono);
  font-size: 12px;
  min-width: 3.5rem;
`;

/* Slash 命令描述 */
export const SlashCommandDesc = styled.span`
  color: hsl(var(--muted-foreground));
  font-size: 12px;
`;

/* 工作区选择按钮 */
export const WorkspaceButton = styled.button<{ $active: boolean; $disabled: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  border-radius: 9999px;
  border: 1px solid
    ${({ $disabled }) =>
      $disabled ? 'transparent' : 'hsl(var(--border) / 0.5)'};
  background: ${({ $disabled }) =>
    $disabled ? 'transparent' : 'hsl(var(--background) / 0.3)'};
  padding: 0.125rem 0.5rem;
  font-size: 11px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  cursor: ${({ $disabled }) => ($disabled ? 'default' : 'pointer')};
  opacity: ${({ $disabled }) => ($disabled ? 0.8 : 1)};
  min-width: 0;
  max-width: 260px;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out);

  ${({ $disabled }) =>
    !$disabled &&
    css`
      &:hover {
        background: hsl(var(--primary) / 0.08);
        color: hsl(var(--foreground));
        border-color: hsl(var(--primary) / 0.3);
      }
    `}

  ${({ $active }) =>
    $active &&
    css`
      background: hsl(var(--primary) / 0.12);
      color: hsl(var(--primary));
      border-color: hsl(var(--primary) / 0.3);
    `}

  span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

/* 工作区下拉菜单 */
export const WorkspaceDropdown = styled.div`
  position: absolute;
  bottom: 100%;
  left: 0;
  z-index: 20;
  margin-bottom: 0.5rem;
  width: 15rem;
  overflow: hidden;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--glass-bg));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  padding: 0.375rem;
  box-shadow: var(--glass-shadow);
  animation: ${slideInTop} 0.25s var(--ease-out);
`;

/* 工作区菜单按钮 */
export const WorkspaceMenuButton = styled.button`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.75rem;
  padding: 0.5rem 0.75rem;
  text-align: left;
  border: none;
  background: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--foreground));
  transition: background-color var(--duration-normal) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.08);
  }
`;
