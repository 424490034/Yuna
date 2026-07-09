import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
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

// info 拖拽遮罩 — 覆盖主内容区（含 webview）
// info webview 是独立渲染进程，会捕获所有鼠标事件导致 document 级 mousemove 失效
// info 拖拽期间渲染此遮罩，强制事件回到父文档层级
export const DragOverlay = styled.div<{ $isDragging?: boolean }>`
  display: ${({ $isDragging }) => ($isDragging ? 'block' : 'none')};
  position: absolute;
  inset: 0;
  z-index: 999;
  background-color: transparent;
  cursor: col-resize;
  user-select: none;
`;

// info AI 面板（暗色主题）
// info $isDragging 为 true 时禁用 width 过渡 — 否则每次 mousemove 触发的新 transition 会"追着鼠标跑"，视觉延迟严重
// info 仅在展开/收起时启用过渡动画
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
    $isOpen ? `1px solid ${Color.EdgeWhiteAlpha08}` : 'none'};
  background-color: ${Color.EdgePanelBackground};
  overflow: hidden;
  transition: ${({ $isDragging }) =>
    $isDragging
      ? 'none'
      : 'width 300ms ease-in-out, min-width 300ms ease-in-out'};
  flex-shrink: 0;
  position: relative;
`;

// info 面板头部（暗色主题）
export const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background-color: ${Color.EdgePanelBackground};
  border-bottom: 1px solid ${Color.EdgeWhiteAlpha08};
  flex-shrink: 0;
`;

// info 面板标题（暗色主题）
export const PanelTitle = styled.span`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  color: ${Color.EdgeWhiteAlpha82};
`;

// info 关闭按钮（暗色主题）
export const CloseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background-color: transparent;
  color: ${Color.EdgeWhiteAlpha55};
  cursor: pointer;
  font-size: ${FontSize.Large};

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
    color: ${Color.EdgeWhiteAlpha82};
  }
`;

// info 面板内容区
export const PanelContent = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

// info 拖拽分隔条 — 位于 AI 面板左边缘（紧贴主内容区分隔线，全部在面板内部以避免 overflow 裁剪）
// info 默认半透明，hover 显示 grip icon 并高亮，拖动中变为品牌色实色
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
    background-color: ${Color.Primary};
    .resize-grip {
      opacity: 1 !important;
      background-color: ${Color.White} !important;
    }
  `}

  &:hover {
    background-color: ${Color.PrimaryAlpha};
  }

  &:hover .resize-grip {
    background-color: ${Color.White};
    opacity: 1;
  }

  // info 中央竖向 grip icon — 圆角竖条，提示此处可水平拖动
  .resize-grip {
    width: 2px;
    height: 28px;
    border-radius: 2px;
    background-color: ${Color.EdgeWhiteAlpha45};
    opacity: 0;
    transition: opacity 150ms ease, background-color 150ms ease;
    pointer-events: none;
  }
`;
