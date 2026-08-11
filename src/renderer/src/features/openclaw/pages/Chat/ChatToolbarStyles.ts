/**
 * ChatToolbar 组件样式
 * 使用 styled-components 和 CSS 变量
 */
import styled, { css } from 'styled-components';
import { spin } from '../../styles/animations';

/* 固定定位浮层坐标 */
export interface FloatingDropdownPosition {
  /* 距离视口顶部 */
  top: number;
  /* 距离视口左侧 */
  left: number;
}

/* 工具栏容器 - 左右分布 */
export const ToolbarContainer = styled.div`
  position: relative;
  z-index: 300;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 3.5rem;
  padding: 1rem 1rem 0.625rem;
  background: hsl(var(--background));
`;

/* 左侧区域 */
export const ToolbarLeft = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  flex: 1;
`;

/* 右侧区域 */
export const ToolbarRight = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
`;

/* Session 选择器容器 */
export const SessionSelectWrapper = styled.div`
  position: relative;
  min-width: 11rem;
  max-width: 320px;
`;

/* Session 选择器按钮 */
export const SessionSelectButton = styled.button.attrs({ type: 'button' })<{ $open: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: 0.5rem;
  border: 1px solid ${({ $open }) => ($open ? 'hsl(var(--primary) / 0.5)' : 'hsl(var(--border))')};
  background-color: hsl(var(--card));
  padding: 0.375rem 0.75rem;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--foreground));
  cursor: pointer;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }

  ${({ $open }) =>
    $open &&
    css`
      box-shadow: var(--glow-primary-sm);
    `}
`;

/* Session 选择器标签文本 */
export const SessionLabel = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* Session 下拉箭头 */
export const SessionArrow = styled.span<{ $open: boolean }>`
  flex-shrink: 0;
  font-size: 10px;
  color: hsl(var(--muted-foreground));
  transition: transform 0.2s;
  transform: rotate(${({ $open }) => ($open ? 180 : 0)}deg);
`;

/* Session 下拉面板 */
export const SessionDropdown = styled.div<FloatingDropdownPosition>`
  position: fixed;
  top: ${({ top }) => top}px;
  left: ${({ left }) => left}px;
  z-index: 1000;
  width: min(420px, calc(var(--ocw-w) - 2rem));
  max-height: min(520px, calc(var(--ocw-h) - 7rem));
  overflow-y: auto;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--popover));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);
  padding: 0.25rem;
`;

/* Agent 分组标题 */
export const AgentGroupLabel = styled.div`
  padding: 0.5rem 0.75rem 0.25rem;
  font-size: 11px;
  font-weight: 600;
  color: hsl(var(--muted-foreground));
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

/* Session 选项容器 */
export const SessionItemRow = styled.div<{ $active: boolean }>`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.25rem;
  border-radius: 0.5rem;
  color: hsl(var(--foreground));
  transition: background-color 0.15s;

  &:hover {
    background-color: hsl(var(--secondary));
  }

  &:hover .session-item-action,
  &:focus-within .session-item-action {
    opacity: 1;
  }

  ${({ $active }) =>
    $active &&
    css`
      background: hsl(var(--primary) / 0.1);
      color: hsl(var(--primary));
      font-weight: 500;
    `}
`;

/* Session 选项按钮 */
export const SessionItemButton = styled.button.attrs({ type: 'button' })<{ $active: boolean }>`
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 0.5rem;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  font-size: 13px;
  color: inherit;
  padding: 0.5rem 0.25rem 0.5rem 0.75rem;

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }

  ${({ $active }) =>
    $active &&
    css`
      font-weight: 500;
    `}
`;

/* Session 操作按钮 */
export const SessionItemActionButton = styled.button.attrs({ type: 'button' })`
  flex-shrink: 0;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 0.375rem;
  border: none;
  background: transparent;
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s, background-color 0.15s, color 0.15s;

  &:hover {
    background: hsl(var(--foreground) / 0.08);
    color: hsl(var(--foreground));
  }

  &:focus-visible {
    opacity: 1;
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* Session 选项文本 */
export const SessionItemText = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
`;

/* Session 选项时间 */
export const SessionItemTime = styled.span`
  flex-shrink: 0;
  font-size: 11px;
  color: hsl(var(--muted-foreground));
`;

/* 新建 Session 按钮 */
export const NewSessionButton = styled.button.attrs({ type: 'button' })`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
  margin-top: 0.25rem;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  font-size: 13px;
  color: hsl(var(--primary));
  font-weight: 500;
  transition: background-color 0.15s;

  &:hover {
    background-color: hsl(var(--primary) / 0.08);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* 问题目录容器 */
export const QuestionDirectoryWrapper = styled.div`
  position: relative;
`;

/* 问题目录下拉面板 */
export const QuestionDirectoryDropdown = styled.div<FloatingDropdownPosition>`
  position: fixed;
  top: ${({ top }) => top}px;
  left: ${({ left }) => left}px;
  z-index: 1000;
  width: min(22rem, calc(var(--ocw-w) - 2rem));
  max-height: min(520px, calc(var(--ocw-h) - 7rem));
  overflow-y: auto;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--popover));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);
  padding: 0.25rem;
`;

/* 问题目录标题 */
export const QuestionDirectoryHeader = styled.div`
  padding: 0.5rem 0.75rem 0.25rem;
  font-size: 11px;
  font-weight: 600;
  color: hsl(var(--muted-foreground));
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

/* 问题目录项按钮 */
export const QuestionDirectoryItemButton = styled.button.attrs({ type: 'button' })`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  padding: 0.5rem 0.75rem;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  color: hsl(var(--foreground));
  transition: background-color 0.15s;

  &:hover {
    background-color: hsl(var(--secondary));
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;

/* 问题目录序号 */
export const QuestionDirectoryItemIndex = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 9999px;
  background: hsl(var(--primary) / 0.12);
  color: hsl(var(--primary));
  font-size: 11px;
  font-weight: 600;
`;

/* 问题目录文本 */
export const QuestionDirectoryItemTitle = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
`;

/* 图标按钮 */
export const IconButton = styled.button.attrs({ type: 'button' })<{ $active?: boolean; $loading?: boolean }>`
  height: 2rem;
  width: 2rem;
  border-radius: 0.5rem;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.2s, color 0.2s, border-color 0.2s;
  color: hsl(var(--foreground));

  &:hover:not(:disabled) {
    background-color: hsl(var(--secondary));
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }

  ${({ $active }) =>
    $active &&
    css`
      background-color: hsl(var(--primary) / 0.15);
      color: hsl(var(--primary)) !important;

      &:hover:not(:disabled) {
        background-color: hsl(var(--primary) / 0.25);
      }
    `}

  ${({ $loading }) =>
    $loading &&
    css`
      & svg {
        animation: ${spin} 1s linear infinite;
      }
    `}
`;

/* 模型选择器容器 */
export const ModelSelectWrapper = styled.div`
  position: relative;
  min-width: 10rem;
  max-width: min(18rem, calc(var(--ocw-w) * 0.28));
  flex-shrink: 1;
`;

/* 模型选择器按钮 */
export const ModelSelectButton = styled.button.attrs({ type: 'button' })<{ $open: boolean; $overridden: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: 0.5rem;
  border: 1px solid ${({ $open }) => ($open ? 'hsl(var(--primary) / 0.5)' : 'hsl(var(--border))')};
  background-color: hsl(var(--card));
  padding: 0.375rem 0.75rem;
  font-size: 12px;
  font-weight: 500;
  color: ${({ $overridden }) => ($overridden ? 'hsl(var(--primary))' : 'hsl(var(--foreground))')};
  cursor: pointer;
  width: 100%;
  min-width: 0;
  transition:
    border-color var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);

  &:hover {
    border-color: hsl(var(--primary) / 0.3);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }

  ${({ $open }) =>
    $open &&
    css`
      box-shadow: var(--glow-primary-sm);
    `}
`;

/* 模型名称文本 */
export const ModelLabel = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 模型下拉箭头 */
export const ModelArrow = styled.span<{ $open: boolean }>`
  flex-shrink: 0;
  font-size: 9px;
  color: hsl(var(--muted-foreground));
  transition: transform 0.2s;
  transform: rotate(${({ $open }) => ($open ? 180 : 0)}deg);
`;

/* 模型下拉面板 */
export const ModelDropdown = styled.div<FloatingDropdownPosition>`
  position: fixed;
  top: ${({ top }) => top}px;
  left: ${({ left }) => left}px;
  z-index: 1000;
  width: min(24rem, calc(var(--ocw-w) - 2rem));
  max-height: min(520px, calc(var(--ocw-h) - 7rem));
  overflow-y: auto;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--border) / 0.5);
  background: hsl(var(--popover));
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);
  padding: 0.25rem;
`;

/* 模型提供商分组标题 */
export const ModelProviderLabel = styled.div`
  padding: 0.5rem 0.75rem 0.25rem;
  font-size: 11px;
  font-weight: 600;
  color: hsl(var(--muted-foreground));
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

/* 模型选项图标容器 */
export const ModelItemIcon = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  overflow: hidden;

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
`;

/* 模型选项按钮 */
export const ModelItemButton = styled.button<{ $active: boolean }>`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  padding: 0.4rem 0.75rem;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  font-size: 12px;
  color: hsl(var(--foreground));
  transition: background-color 0.15s;

  &:hover {
    background-color: hsl(var(--secondary));
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }

  ${({ $active }) =>
    $active &&
    css`
      background: hsl(var(--primary) / 0.1);
      color: hsl(var(--primary));
      font-weight: 500;
    `}
`;

/* 模型选项名称 */
export const ModelItemName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
`;

/* 模型选项提供商标签 */
export const ModelItemProvider = styled.span`
  flex-shrink: 0;
  font-size: 10px;
  color: hsl(var(--muted-foreground));
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  background: hsl(var(--muted) / 0.3);
`;

/* 重置模型按钮 */
export const ResetModelButton = styled.button`
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  padding: 0.4rem 0.75rem;
  margin-top: 0.25rem;
  border: none;
  background: none;
  cursor: pointer;
  text-align: left;
  font-size: 12px;
  color: hsl(var(--destructive));
  font-weight: 500;
  transition: background-color 0.15s;

  &:hover {
    background-color: hsl(var(--destructive) / 0.08);
  }

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.7);
    outline-offset: 2px;
  }
`;
