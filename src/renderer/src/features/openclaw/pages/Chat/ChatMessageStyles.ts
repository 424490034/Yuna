/**
 * ChatMessage 组件样式
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css } from 'styled-components';

/* 消息行容器 */
export const MessageRow = styled.div<{ $isUser: boolean }>`
  display: flex;
  gap: 0.75rem;
  animation: message-enter 0.3s var(--ease-out);

  ${({ $isUser }) =>
    $isUser &&
    css`
      flex-direction: row-reverse;
    `}

  @keyframes message-enter {
    0% {
      opacity: 0;
      transform: translateY(12px);
    }
    100% {
      opacity: 1;
      transform: translateY(0);
    }
  }
`;

/* 头像容器 */
export const AvatarContainer = styled.div`
  position: relative;
  display: flex;
  height: 2rem;
  width: 2rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  margin-top: 0.25rem;
  background: var(--gradient-primary);
  color: hsl(var(--primary-foreground));
  box-shadow: var(--shadow-primary);

  /* 头像光晕 */
  &::after {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: inherit;
    background: inherit;
    filter: blur(10px);
    opacity: 0.35;
    z-index: -1;
    animation: avatar-glow 2s ease-in-out infinite;
  }

  @keyframes avatar-glow {
    0%, 100% {
      opacity: 0.25;
      transform: scale(1);
    }
    50% {
      opacity: 0.45;
      transform: scale(1.05);
    }
  }
`;

/* 内容容器 */
export const ContentContainer = styled.div<{ $isUser: boolean }>`
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  max-width: 80%;
  gap: 0.5rem;

  ${({ $isUser }) =>
    $isUser
      ? css`
          align-items: flex-end;
        `
      : css`
          align-items: flex-start;
        `}
`;

/* 消息气泡 */
export const MessageBubbleContainer = styled.div<{ $isUser: boolean }>`
  position: relative;
  border-radius: 1rem;
  padding: 0.75rem 1rem;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  /* 悬停效果 */
  &:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-hover);
  }

  ${({ $isUser }) =>
    $isUser
      ? css`
          background: var(--gradient-primary);
          color: hsl(var(--primary-foreground));
          box-shadow: var(--shadow-primary);

          /* 用户消息右上角色块光晕 */
          &::before {
            content: '';
            position: absolute;
            top: -30%;
            right: -20%;
            width: 80%;
            height: 100%;
            background: radial-gradient(
              ellipse at center,
              hsl(var(--primary-foreground) / 0.1) 0%,
              transparent 70%
            );
            pointer-events: none;
            border-radius: inherit;
          }
        `
      : css`
          background: var(--gradient-card);
          color: hsl(var(--foreground));
          box-shadow: var(--shadow-primary);
          width: 100%;
        `}
`;

/* 用户文本 */
export const UserText = styled.p`
  white-space: pre-wrap;
  word-break: break-all;
  font-size: 0.875rem;
  margin: 0;
`;

/* Markdown容器 */
export const MarkdownContainer = styled.div`
  max-width: none;
  word-break: break-all;

  & p {
    margin: 0;
  }

  & pre {
    background: hsl(var(--muted) / 0.5);
    border-radius: 0.5rem;
    padding: 1rem;
    overflow-x: auto;
    margin: 0.5rem 0;
    border: 1px solid hsl(var(--border) / 0.3);
  }

  & code {
    font-size: 0.875rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  & a {
    background: var(--gradient-primary);
    background-clip: text;
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    font-weight: 500;

    &:hover {
      text-decoration: underline;
    }
  }
`;

/* 流式光标 */
export const StreamingCursor = styled.span`
  display: inline-block;
  width: 0.5rem;
  height: 1rem;
  background: var(--gradient-primary);
  border-radius: 2px;
  animation: cursor-blink 1s ease-in-out infinite;
  margin-left: 0.125rem;
  box-shadow: 0 0 8px hsl(var(--primary) / 0.5);

  @keyframes cursor-blink {
    0%, 100% {
      opacity: 1;
    }
    50% {
      opacity: 0.4;
    }
  }
`;

/* 思考块容器 */
export const ThinkingBlockContainer = styled.div`
  width: 100%;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--muted) / 0.3);
  font-size: 14px;
  overflow: hidden;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);
  }
`;

/* 思考块标题按钮 */
export const ThinkingBlockHeader = styled.button`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 0.75rem;
  color: hsl(var(--primary));
  background: none;
  border: none;
  cursor: pointer;
  transition: color var(--duration-normal) var(--ease-out);

  &:hover {
    color: hsl(var(--foreground));
  }
`;

/* 思考块内容 */
export const ThinkingBlockContent = styled.div`
  padding: 0 0.75rem 0.75rem;
  color: hsl(var(--muted-foreground));
`;

/* 工具卡片容器 */
export const ToolCardContainer = styled.div`
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--muted) / 0.3);
  font-size: 14px;
  overflow: hidden;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);
  }
`;

/* 工具卡片标题按钮 */
export const ToolCardHeader = styled.button`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.375rem 0.75rem;
  color: hsl(var(--primary));
  background: none;
  border: none;
  cursor: pointer;
  transition: color var(--duration-normal) var(--ease-out);

  &:hover {
    color: hsl(var(--foreground));
  }
`;

/* 工具卡片内容 */
export const ToolCardContent = styled.pre`
  padding: 0 0.75rem 0.5rem;
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  overflow-x: auto;
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
`;

/* 工具状态栏容器 */
export const ToolStatusBarContainer = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
`;

/* 工具状态项 */
export const ToolStatusItem = styled.div<{
  $status: 'running' | 'completed' | 'error';
}>`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  border: 1px solid;
  padding: 0.5rem 0.75rem;
  font-size: 0.75rem;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  ${({ $status }) => {
    switch ($status) {
      case 'running':
        return css`
          border-color: hsl(var(--primary) / 0.3);
          background: linear-gradient(
            135deg,
            hsl(var(--primary) / 0.1) 0%,
            hsl(var(--primary) / 0.03) 100%
          );
          color: hsl(var(--foreground));
          box-shadow: var(--shadow-primary);
        `;
      case 'error':
        return css`
          border-color: hsl(var(--destructive) / 0.3);
          background: linear-gradient(
            135deg,
            hsl(var(--destructive) / 0.1) 0%,
            hsl(var(--destructive) / 0.03) 100%
          );
          color: hsl(var(--destructive));
          box-shadow: 0 0 12px hsl(var(--destructive) / 0.2);
        `;
      default:
        return css`
          border-color: hsl(var(--border) / 0.5);
          background: hsl(var(--muted) / 0.2);
          color: hsl(var(--muted-foreground));
        `;
    }
  }}
`;

/* 文件卡片容器 */
export const FileCardContainer = styled.div<{ $clickable: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.75rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  padding: 0.625rem 0.75rem;
  background: hsl(var(--card));
  max-width: 220px;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  ${({ $clickable }) =>
    $clickable &&
    css`
      cursor: pointer;

      &:hover {
        background: hsl(var(--primary) / 0.05);
        border-color: hsl(var(--primary) / 0.3);
        box-shadow: var(--shadow-primary);
        transform: translateY(-2px);
      }

      &:active {
        transform: scale(0.98);
      }
    `}
`;

/* 文件信息容器 */
export const FileInfoContainer = styled.div`
  min-width: 0;
  overflow: hidden;
`;

/* 文件名 */
export const FileNameText = styled.p`
  font-size: 0.75rem;
  font-weight: 500;
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 文件大小 */
export const FileSizeText = styled.p`
  font-size: 10px;
  color: hsl(var(--muted-foreground));
  margin: 0;
`;

/* 图片缩略图容器 */
export const ImageThumbnailContainer = styled.div`
  position: relative;
  width: 9rem;
  height: 9rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--muted));
  overflow: hidden;
  cursor: zoom-in;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  & img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform var(--duration-normal) var(--ease-out);
  }

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-primary);
    transform: translateY(-2px);

    & img {
      transform: scale(1.05);
    }
  }
`;

/* 图片悬浮遮罩 */
export const ImageHoverOverlay = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: hsl(var(--foreground) / 0.2);
  color: hsl(var(--primary-foreground));
  opacity: 0;
  transition: opacity var(--duration-normal) var(--ease-out);

  &:hover {
    opacity: 1;
  }
`;

/* 图片预览卡片 */
export const ImagePreviewCardContainer = styled.div`
  position: relative;
  max-width: 20rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--muted));
  overflow: hidden;
  cursor: zoom-in;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  & img {
    display: block;
    width: 100%;
  }

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    box-shadow: var(--shadow-hover);
    transform: translateY(-2px);
  }
`;

/* 图片灯箱容器 */
export const ImageLightboxContainer = styled.div`
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: hsl(var(--foreground) / 0.8);
  backdrop-filter: blur(8px);
  animation: fade-in 0.2s var(--ease-out);

  @keyframes fade-in {
    0% {
      opacity: 0;
    }
    100% {
      opacity: 1;
    }
  }
`;

/* 图片灯箱内容 */
export const ImageLightboxContent = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;

  & img {
    max-width: 90%;
    max-height: 85%;
    border-radius: 0.5rem;
    box-shadow: 0 25px 50px -12px hsl(var(--foreground) / 0.3);
    object-fit: contain;
    animation: zoom-in 0.25s var(--ease-out);
  }

  @keyframes zoom-in {
    0% {
      opacity: 0;
      transform: scale(0.95);
    }
    100% {
      opacity: 1;
      transform: scale(1);
    }
  }
`;

/* 灯箱按钮容器 */
export const LightboxButtonContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/* 灯箱按钮 */
export const LightboxButton = styled.button`
  height: 2rem;
  width: 2rem;
  border-radius: 9999px;
  border: none;
  background: hsl(var(--foreground) / 0.1);
  color: hsl(var(--foreground));
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  &:hover {
    background: hsl(var(--foreground) / 0.2);
    transform: scale(1.05);
  }

  &:active {
    transform: scale(0.95);
  }
`;

/* 悬浮操作栏 */
export const HoverBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0 0.25rem;
  opacity: 0;
  transition: opacity var(--duration-normal) var(--ease-out);
  user-select: none;

  ${MessageRow}:hover & {
    opacity: 1;
  }
`;

/* 时间戳文本 */
export const TimestampText = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
`;

/* 复制按钮 */
export const CopyButton = styled.button`
  height: 1.5rem;
  width: 1.5rem;
  border-radius: 9999px;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: hsl(var(--muted-foreground));
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.1);
    color: hsl(var(--primary));
  }

  &:active {
    transform: scale(0.95);
  }
`;

/* 图片列表容器 */
export const ImageListContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
`;

/* 文件列表容器 */
export const FileListContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
`;

/* 占位图片容器 */
export const PlaceholderImageContainer = styled.div`
  width: 9rem;
  height: 9rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--muted));
  display: flex;
  align-items: center;
  justify-content: center;
  color: hsl(var(--muted-foreground));
`;

/* 工具调用隐藏时的紧凑摘要徽章 */
export const ToolSummaryBadgeContainer = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: 9999px;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--muted) / 0.3);
  padding: 0.25rem 0.625rem;
  font-size: 11px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  cursor: default;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    background-color var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    background: hsl(var(--primary) / 0.05);
    color: hsl(var(--primary));
  }
`;

/* 思考过程隐藏时的紧凑摘要徽章 */
export const ThinkingSummaryBadgeContainer = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: 9999px;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--muted) / 0.3);
  padding: 0.25rem 0.625rem;
  font-size: 11px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  cursor: default;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    background-color var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
    background: hsl(var(--primary) / 0.05);
    color: hsl(var(--primary));
  }
`;
