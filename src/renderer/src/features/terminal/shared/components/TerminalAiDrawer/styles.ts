import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

// info 终端 AI 抽屉默认/最小/最大宽度
export const DEFAULT_DRAWER_WIDTH = 360;
export const MIN_DRAWER_WIDTH = 280;
export const MAX_DRAWER_WIDTH = 720;

// info 终端 AI 抽屉根容器（暗色主题）
// info 宽度由 $panelWidth 动态控制（用户可拖动 ResizeHandle 调整）
export const DrawerWrapper = styled.div<{
  $visible: boolean;
  $panelWidth: number;
  $isDragging?: boolean;
}>`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background-color: ${Color.EdgePanelBackground};
  border-left: 1px solid ${Color.EdgeWhiteAlpha08};
  // info 拖动中禁用过渡动画 — 让宽度实时跟随鼠标，否则会有滞后感
  // info 关闭/打开抽屉时启用 0.25s 过渡 — 平滑动画
  transition: ${({ $isDragging }) =>
    $isDragging ? 'none' : 'width 0.25s ease'};
  width: ${({ $visible, $panelWidth }) => ($visible ? `${$panelWidth}px` : '0px')};
  flex-shrink: 0;
  position: relative;
`;

// info 拖拽遮罩 — 全屏覆盖（z-index 极高），阻止终端/webview 捕获鼠标事件
// info 仅在拖拽期间显示，强制事件回到 document 层级
export const DragOverlay = styled.div<{ $visible: boolean }>`
  display: ${({ $visible }) => ($visible ? 'block' : 'none')};
  position: fixed;
  inset: 0;
  z-index: 9999;
  background-color: transparent;
  cursor: col-resize;
  user-select: none;
`;

// info 抽屉内部内容容器 — 宽度跟随父容器（100%），避免与 DrawerWrapper 的 width 不同步
export const DrawerContent = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
`;

// info 抽屉左边缘拖动分隔条 — 与 Edge 的 AiPanelLayout 视觉一致
// info hover 显示 grip icon，拖动中高亮品牌色
export const DrawerResizeHandle = styled.div<{
  $visible: boolean;
  $isDragging?: boolean;
}>`
  display: ${({ $visible }) => ($visible ? 'flex' : 'none')};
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

// info 对话消息区域（暗色滚动条）
export const ChatArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  background-color: ${Color.EdgePanelBackground};

  &::-webkit-scrollbar {
    width: 6px;
  }
  &::-webkit-scrollbar-track {
    background: transparent;
  }
  &::-webkit-scrollbar-thumb {
    background: ${Color.EdgeWhiteAlpha15};
    border-radius: 3px;
  }
  &::-webkit-scrollbar-thumb:hover {
    background: ${Color.EdgeWhiteAlpha30};
  }
`;

// info 输入区域（暗色背景）
export const SenderRow = styled.div`
  flex-shrink: 0;
  padding: 8px 12px 12px;
  background-color: ${Color.EdgePanelBackground};
  border-top: 1px solid ${Color.EdgeWhiteAlpha08};
`;

// info 模型切换按钮图标样式
export const IconStyle: React.CSSProperties = {
  fontSize: 16,
  color: Color.EdgeWhiteAlpha82,
};

// info 工具审批提示栏
export const ApprovalBar = styled.div`
  flex-shrink: 0;
  padding: 8px 12px;
  margin: 0 12px 4px;
  background: rgba(250, 173, 20, 0.12);
  border: 1px solid rgba(250, 173, 20, 0.3);
  border-radius: 8px;

  .approval-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .approval-tool-name {
    font-size: ${FontSize.Small};
    color: ${Color.EdgeWhiteAlpha82};
    strong {
      color: #faad14;
    }
  }
`;

// info 头部额外内容行（工作区路径 + 模式选择器）
export const HeaderExtraRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px 8px;
  flex-wrap: wrap;
`;

// info 工作区路径上下文标签
export const WorkspaceBadge = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  margin: 0 12px 8px;
  font-size: ${FontSize.Small};
  color: ${Color.EdgeWhiteAlpha55};
  background-color: ${Color.EdgeWhiteAlpha06};
  border-radius: 6px;
  border: 1px solid ${Color.EdgeWhiteAlpha08};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 0;

  // info 路径文本截断
  .workspace-path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl;
    text-align: left;
  }
`;
