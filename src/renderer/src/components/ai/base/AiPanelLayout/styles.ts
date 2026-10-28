import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 布局容器
export const LayoutWrapper = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
`;

// info 主内容区
export const MainContent = styled.div`
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  display: flex;
  position: relative;
`;

// info 拖拽遮罩
export const DragOverlay = styled.div<{ $isDragging?: boolean }>`
  display: ${({ $isDragging }) => ($isDragging ? 'block' : 'none')};
  position: absolute;
  inset: 0;
  z-index: 999;
  background-color: transparent;
  cursor: col-resize;
  user-select: none;
`;

// info AI 面板
export const AIPanel = styled.div<{
  $isOpen: boolean;
  $panelWidth: number;
  $isDragging?: boolean;
}>`
  display: flex;
  flex-direction: column;
  width: ${({ $isOpen, $panelWidth }) => ($isOpen ? `${$panelWidth}px` : '0')};
  min-width: ${({ $isOpen }) => ($isOpen ? '280px' : '0')};
  height: 100%;
  border-left: ${({ $isOpen }) =>
    $isOpen ? '0.5px solid var(--border-color)' : 'none'};
  background: var(--card);
  overflow: hidden;
  transition: ${({ $isDragging }) =>
    $isDragging
      ? 'none'
      : 'width 300ms ease-in-out, min-width 300ms ease-in-out'};
  flex-shrink: 0;
  position: relative;
`;

// info 面板头部
export const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: var(--card);
  border-bottom: 0.5px solid var(--border-color);
  flex-shrink: 0;
`;

// info 面板标题
export const PanelTitle = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 关闭按钮
export const CloseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background-color: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: ${FontSize.Large};
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover {
    background-color: var(--edge-white-alpha-10);
    color: var(--text-primary);
  }
`;

// info 面板内容区
export const PanelContent = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

// info 拖拽分隔条
export const ResizeHandle = styled.div<{ $isOpen: boolean; $isDragging?: boolean }>`
  display: ${({ $isOpen }) => ($isOpen ? 'flex' : 'none')};
  position: absolute;
  top: 0;
  left: 0;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  background-color: transparent;
  z-index: 20;
  align-items: center;
  justify-content: center;
  transition: background-color 150ms ease;
  user-select: none;

  ${({ $isDragging }) =>
    $isDragging &&
    `
    background-color: var(--primary);
    .resize-grip {
      opacity: 1 !important;
      background-color: var(--white) !important;
    }
  `}

  &:hover {
    background-color: var(--primary-alpha);
  }

  &:hover .resize-grip {
    background-color: var(--white);
    opacity: 1;
  }

  .resize-grip {
    width: 2px;
    height: 28px;
    border-radius: 2px;
    background-color: var(--text-secondary);
    opacity: 0;
    transition: opacity 150ms ease, background-color 150ms ease;
    pointer-events: none;
  }
`;