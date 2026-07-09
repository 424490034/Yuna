/**
 * TitleBar 组件样式
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css } from 'styled-components';

/* 标题栏容器 */
export const TitleBarWrapper = styled.div`
  display: flex;
  height: 2.5rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid hsl(var(--border));
  background-color: hsl(var(--background));
  padding: 0 0.75rem;
  user-select: none;
`;

/* 拖拽区域 */
export const DragRegion = styled.div<{ $maximized?: boolean }>`
  display: flex;
  flex-grow: 1;
  align-items: center;
  gap: 0.5rem;
  cursor: ${({ $maximized }) => ($maximized ? 'default' : 'move')};
`;

/* 标题文本 */
export const TitleText = styled.span`
  font-size: 0.875rem;
  font-weight: 500;
  color: hsl(var(--foreground));
`;

/* 窗口控制按钮容器 */
export const WindowControlsContainer = styled.div`
  display: flex;
  height: 100%;
  align-items: center;
  -webkit-app-region: no-drag;
`;

/* 窗口控制按钮 */
export const WindowButton = styled.button<{ $variant?: 'default' | 'close' }>`
  display: flex;
  height: 100%;
  width: 2.75rem;
  align-items: center;
  justify-content: center;
  color: hsl(var(--muted-foreground));
  transition:
    background-color 0.2s,
    color 0.2s;
  border: none;
  background: transparent;
  cursor: pointer;
  -webkit-app-region: no-drag;

  ${({ $variant }) =>
    $variant === 'close'
      ? css`
          &:hover {
            background-color: hsl(var(--destructive));
            color: hsl(var(--destructive-foreground));
          }
        `
      : css`
          &:hover {
            background-color: hsl(var(--muted));
          }
        `}
`;
