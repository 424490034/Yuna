/**
 * Sidebar 组件样式
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css, keyframes } from 'styled-components';

/* 滑入动画 */
const slideInLeft = keyframes`
  0% {
    opacity: 0;
    transform: translateY(-50%) scaleY(0);
  }
  100% {
    opacity: 1;
    transform: translateY(-50%) scaleY(1);
  }
`;

/* 侧边栏容器 */
export const SidebarContainer = styled.div<{ $collapsed: boolean }>`
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  border-right: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--glass-bg));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  transition:
    width 0.3s var(--ease-out),
    background-color var(--duration-normal) var(--ease-smooth);

  ${({ $collapsed }) =>
    $collapsed
      ? css`
          width: 4rem;
        `
      : css`
          width: 12rem;
        `}

  /* 玻璃边框效果 */
  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-right: 1px solid hsl(var(--glass-border));
    pointer-events: none;
  }
`;

/* Logo 区域 */
export const LogoArea = styled.div<{ $collapsed: boolean }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 3.5rem;
  border-bottom: 1px solid hsl(var(--border) / 0.3);
  overflow: hidden;

  ${({ $collapsed }) =>
    $collapsed
      ? css`
          font-size: 0.875rem;
        `
      : css`
          font-size: 1.125rem;
        `}

  /* Logo 渐变光效 */
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--gradient-primary);
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
  }
`;

/* Logo 文本按钮 */
export const LogoText = styled.button.attrs({ type: 'button' })`
  position: relative;
  border: none;
  background: transparent;
  cursor: pointer;
  font: inherit;
  font-weight: 700;
  color: hsl(var(--foreground));
  background-image: var(--gradient-primary);
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  transition: all var(--duration-normal) var(--ease-smooth);

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 4px;
    border-radius: 0.375rem;
  }
`;

/* 导航菜单 */
export const NavMenu = styled.nav`
  flex-shrink: 0;
  padding: 0.5rem 0;
  overflow-x: hidden;
`;

/* 历史新建按钮 */
export const HistoryNewButton = styled.button.attrs({ type: 'button' })`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: calc(100% - 1rem);
  margin: 0 0.5rem 0.5rem;
  padding: 0.625rem 0.75rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.55);
  background: hsl(var(--card) / 0.75);
  color: hsl(var(--foreground));
  cursor: pointer;
  font-size: 0.875rem;
  font-weight: 600;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.08);
    border-color: hsl(var(--primary) / 0.32);
  }

  &:active {
    transform: scale(0.98);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* 导航项按钮 */
export const NavItemButton = styled.button<{
  $active: boolean;
  $collapsed: boolean;
}>`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 0.75rem 1rem;
  font-size: 0.875rem;
  border: none;
  background: transparent;
  cursor: pointer;
  overflow: hidden;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  ${({ $active }) =>
    $active
      ? css`
          color: hsl(var(--primary-foreground));
          font-weight: 600;

          /* 渐变背景 */
          background: var(--gradient-primary);

          /* 左侧选中光条 */
          &::before {
            content: '';
            position: absolute;
            left: 0;
            top: 50%;
            transform: translateY(-50%);
            width: 3px;
            height: 60%;
            background: hsl(var(--primary-foreground));
            border-radius: 0 2px 2px 0;
            box-shadow: var(--glow-primary-sm);
            animation: ${slideInLeft} 0.25s var(--ease-out) forwards;
          }

          /* 右上角色块光晕 */
          &::after {
            content: '';
            position: absolute;
            top: -20%;
            right: -20%;
            width: 60%;
            height: 80%;
            background: radial-gradient(
              ellipse at center,
              hsl(var(--primary-foreground) / 0.15) 0%,
              transparent 70%
            );
            pointer-events: none;
          }

          /* 图标样式 */
          & > span:first-child {
            filter: drop-shadow(0 0 6px hsl(var(--primary-foreground) / 0.5));
          }
        `
      : css`
          color: hsl(var(--muted-foreground));

          /* 悬停态 */
          &:hover {
            background-color: hsl(var(--primary) / 0.08);
            color: hsl(var(--foreground));

            /* 左侧悬停微光条 */
            &::before {
              content: '';
              position: absolute;
              left: 0;
              top: 50%;
              transform: translateY(-50%);
              width: 2px;
              height: 40%;
              background: hsl(var(--primary) / 0.4);
              border-radius: 0 2px 2px 0;
            }

            /* 图标 glow */
            & > span:first-child {
              filter: drop-shadow(0 0 4px hsl(var(--primary) / 0.4));
            }
          }

          /* 点击反馈 */
          &:active {
            transform: scale(0.98);
          }
        `}

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: -2px;
  }

  ${({ $collapsed }) =>
    $collapsed &&
    css`
      justify-content: center;
      padding: 0.75rem 0;
    `}
`;

/* 图标容器 */
export const IconWrapper = styled.span`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    transform var(--duration-normal) var(--ease-elastic),
    filter var(--duration-normal) var(--ease-smooth);

  /* 父级悬停时的图标动画 */
  button:hover & {
    transform: scale(1.1);
  }

  /* 父级点击时的图标动画 */
  button:active & {
    transform: scale(0.95);
  }
`;

/* 标签文本 */
export const LabelText = styled.span`
  position: relative;
  white-space: nowrap;
  transition: opacity var(--duration-normal) var(--ease-out);
`;

/* 历史区域容器 */
export const HistorySection = styled.section`
  flex: 1;
  min-height: 0;
  padding: 0.25rem 0.5rem 0.75rem;
  overflow-y: auto;
  overflow-x: hidden;
`;

/* 历史区域标题 */
export const HistoryHeader = styled.div`
  padding: 0.375rem 0.5rem 0.5rem;
  color: hsl(var(--muted-foreground));
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
`;

/* 历史分桶容器 */
export const HistoryBucket = styled.div`
  margin-bottom: 0.25rem;
`;

/* 历史分桶按钮 */
export const HistoryBucketButton = styled.button.attrs({ type: 'button' })`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  width: 100%;
  padding: 0.375rem 0.5rem;
  border: none;
  border-radius: 0.5rem;
  background: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  font-size: 0.75rem;
  font-weight: 600;
  text-align: left;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.08);
    color: hsl(var(--foreground));
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* 历史分桶展开图标 */
export const HistoryBucketIcon = styled.span<{ $expanded: boolean }>`
  display: flex;
  align-items: center;
  justify-content: center;
  transform: rotate(${({ $expanded }) => ($expanded ? 90 : 0)}deg);
  transition: transform var(--duration-normal) var(--ease-out);
`;

/* 历史会话列表 */
export const HistoryList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.125rem 0 0.25rem;
`;

/* 历史会话行 */
export const HistoryItemRow = styled.div`
  position: relative;
  display: flex;
  align-items: stretch;
  border-radius: 0.75rem;
  overflow: hidden;

  &:hover > div:last-child,
  &:focus-within > div:last-child {
    opacity: 1;
    pointer-events: auto;
  }
`;

/* 历史会话按钮 */
export const HistoryItemButton = styled.button.attrs({ type: 'button' })<{
  $active: boolean;
}>`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.5rem 3.375rem 0.5rem 0.625rem;
  border: 1px solid
    ${({ $active }) =>
      $active ? 'hsl(var(--primary) / 0.34)' : 'hsl(var(--border) / 0.35)'};
  border-radius: 0.75rem;
  background: ${({ $active }) =>
    $active ? 'hsl(var(--primary) / 0.12)' : 'hsl(var(--card) / 0.45)'};
  color: hsl(var(--foreground));
  cursor: pointer;
  text-align: left;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.1);
    border-color: hsl(var(--primary) / 0.28);
  }

  &:active {
    transform: scale(0.99);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* 历史会话元信息 */
export const HistoryItemMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
`;

/* 历史会话智能体标识 */
export const HistoryAgentBadge = styled.span`
  flex-shrink: 0;
  max-width: 3.5rem;
  padding: 0.0625rem 0.3125rem;
  border-radius: 999px;
  background: hsl(var(--primary) / 0.12);
  color: hsl(var(--primary));
  font-size: 0.625rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 历史会话频道标识 */
export const HistoryChannelBadge = styled.span`
  flex-shrink: 0;
  max-width: 4rem;
  padding: 0.0625rem 0.3125rem;
  border-radius: 999px;
  background: hsl(217 91% 60% / 0.1);
  color: hsl(217 91% 45%);
  font-size: 0.625rem;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 历史会话标题 */
export const HistoryItemTitle = styled.span`
  min-width: 0;
  overflow: hidden;
  color: hsl(var(--foreground));
  font-size: 0.8125rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 历史会话预览 */
export const HistoryItemPreview = styled.span`
  overflow: hidden;
  color: hsl(var(--muted-foreground));
  font-size: 0.75rem;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 历史会话操作区 */
export const HistoryItemActions = styled.div`
  position: absolute;
  top: 0.375rem;
  right: 0.375rem;
  display: flex;
  gap: 0.125rem;
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--duration-normal) var(--ease-out);
`;

/* 历史会话操作按钮 */
export const HistoryActionButton = styled.button.attrs({ type: 'button' })`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.375rem;
  height: 1.375rem;
  border: 1px solid hsl(var(--border) / 0.45);
  border-radius: 0.5rem;
  background: hsl(var(--card) / 0.92);
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  transition:
    background-color var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out),
    transform var(--duration-fast) var(--ease-out);

  &:hover {
    background: hsl(var(--primary) / 0.12);
    border-color: hsl(var(--primary) / 0.3);
    color: hsl(var(--foreground));
  }

  &:active {
    transform: scale(0.94);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* 历史重命名行 */
export const HistoryEditRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  width: 100%;
  padding: 0.375rem;
  border: 1px solid hsl(var(--primary) / 0.28);
  border-radius: 0.75rem;
  background: hsl(var(--card) / 0.78);
`;

/* 历史重命名输入框 */
export const HistoryEditInput = styled.input`
  flex: 1;
  min-width: 0;
  height: 1.75rem;
  padding: 0 0.5rem;
  border: 1px solid hsl(var(--border) / 0.6);
  border-radius: 0.5rem;
  outline: none;
  background: hsl(var(--background) / 0.72);
  color: hsl(var(--foreground));
  font-size: 0.8125rem;

  &:focus {
    border-color: hsl(var(--primary) / 0.5);
    box-shadow: 0 0 0 2px hsl(var(--primary) / 0.12);
  }
`;

/* 历史搜索容器 */
export const HistorySearchContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin: 0 0.5rem 0.5rem;
  padding: 0.375rem 0.5rem;
  border-radius: 0.5rem;
  border: 1px solid hsl(var(--border) / 0.45);
  background: hsl(var(--background) / 0.5);
  transition: border-color var(--duration-normal) var(--ease-out);

  &:focus-within {
    border-color: hsl(var(--primary) / 0.5);
  }
`;

/* 历史搜索输入框 */
export const HistorySearchInput = styled.input`
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: hsl(var(--foreground));
  font-size: 0.75rem;

  &::placeholder {
    color: hsl(var(--muted-foreground) / 0.6);
  }
`;

/* 历史搜索清除按钮 */
export const HistorySearchClearButton = styled.button.attrs({ type: 'button' })`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1rem;
  height: 1rem;
  border: none;
  border-radius: 0.25rem;
  background: transparent;
  color: hsl(var(--muted-foreground) / 0.6);
  cursor: pointer;
  transition: color var(--duration-normal) var(--ease-out);

  &:hover {
    color: hsl(var(--foreground));
  }
`;

/* 历史空状态 */
export const HistoryEmptyText = styled.div`
  padding: 0.75rem 0.5rem;
  color: hsl(var(--muted-foreground));
  font-size: 0.8125rem;
  text-align: center;
`;
