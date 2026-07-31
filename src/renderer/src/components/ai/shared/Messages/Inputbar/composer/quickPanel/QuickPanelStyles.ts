// info QuickPanel 样式 — 面板组件样式定义
// info 基于 Cherry Studio 视觉风格迁移，使用 styled-components
import styled, { css, keyframes } from 'styled-components';

// info 面板滑入动画
const panelSlideIn = keyframes`
  from {
    opacity: 0;
    transform: translateY(2px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
`;

// info 面板外层容器（绝对定位在编辑器上方）
export const PanelWrapper = styled.div<{ $isVisible: boolean; $maxHeight: number }>`
  position: absolute;
  right: 8px;
  left: 8px;
  bottom: 100%;
  margin-bottom: 4px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  transform-origin: bottom;
  max-height: ${({ $maxHeight }) => $maxHeight}px;
  z-index: 100;
  transition: max-height 200ms ease-in-out;
  ${({ $isVisible }) =>
    $isVisible
      ? css`
          visibility: visible;
          pointer-events: auto;
        `
      : css`
          visibility: hidden;
          pointer-events: none;
          overflow: hidden;
        `}
`;

// info 面板主体容器
export const PanelBodyContainer = styled.div<{ $isVisible: boolean }>`
  position: relative;
  isolation: isolate;
  transform: translateZ(0);
  overflow: hidden;
  border-radius: 12px;
  background: color-mix(in srgb, var(--card, #ffffff) 76%, transparent);
  border: 0.5px solid var(--border-color, #e5e7eb);
  padding: 5px 0;
  backdrop-filter: blur(20px);
  will-change: transform, opacity;
  transition:
    transform 140ms cubic-bezier(0.16, 1, 0.3, 1),
    opacity 200ms ease-out;

  ${({ $isVisible }) =>
    $isVisible
      ? css`
          transform: translateY(0);
          opacity: 1;
          animation: ${panelSlideIn} 140ms cubic-bezier(0.16, 1, 0.3, 1);
        `
      : css`
          transform: translateY(8px);
          opacity: 0;
          transition-delay: 0ms, 80ms;
          transition-duration: 80ms, 100ms;
          transition-timing-function: cubic-bezier(0.4, 0, 1, 1), ease-out;
        `}

  &::-webkit-scrollbar {
    width: 3px;
  }
`;

// info 面板折叠状态提示
export const PanelCollapsedText = styled.div`
  padding: 16px;
  text-align: center;
  font-size: 13px;
  color: var(--text-tertiary, #999);
`;

// info 面板列表区域
export const PanelListRegion = styled.div<{ $height: number }>`
  position: relative;
  flex-shrink: 0;
  height: ${({ $height }) => $height}px;
  overflow-y: auto;
`;

// info 面板底部固定区域
export const PanelFixedBottom = styled.div`
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  background: transparent;
`;

// info 面板底部栏
export const PanelFooter = styled.div`
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 12px 5px;
`;

// info 面板底部栏左侧标题
export const PanelFooterLeft = styled.div`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-tertiary, #999);
`;

// info 面板底部栏右侧快捷键提示
export const PanelFooterRight = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: flex-end;
  gap: 16px;
  font-size: 12px;
  color: var(--text-tertiary, #999);
`;

// info 面板底部栏快捷键分组
export const PanelFooterKeyGroup = styled.span<{ $active?: boolean }>`
  display: flex;
  align-items: center;
  gap: 4px;
  color: ${({ $active }) =>
    $active ? 'var(--text-primary, #1a1a1a)' : 'var(--text-tertiary, #999)'};
`;

// info 面板行
export const PanelRow = styled.div<{
  $active: boolean;
  $disabled: boolean;
  $selected: boolean;
  $canHover: boolean;
}>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 0 5px 1px;
  height: 30px;
  border-radius: 6px;
  padding: 5px;
  transition: background-color 100ms;

  ${({ $disabled }) =>
    $disabled
      ? css`
          cursor: not-allowed;
          opacity: 0.4;
        `
      : css`
          cursor: pointer;
        `}

  ${({ $selected }) =>
    $selected &&
    css`
      background: var(--hover-bg, rgba(0, 0, 0, 0.06));
    `}

  ${({ $active }) =>
    $active &&
    css`
      background: var(--hover-bg, rgba(0, 0, 0, 0.06));
    `}

  ${({ $canHover }) =>
    $canHover &&
    css`
      &:hover {
        background: var(--hover-bg, rgba(0, 0, 0, 0.06));
      }
    `}
`;

// info 面板行内容区域
export const PanelRowContent = styled.div`
  display: flex;
  flex: 1;
  flex-shrink: 0;
  align-items: center;
  gap: 5px;
  max-width: 60%;
`;

// info 面板行图标
export const PanelRowIcon = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--text-tertiary, #999);
`;

// info 面板行标签
export const PanelRowLabel = styled.span`
  flex: 1;
  flex-shrink: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  line-height: 16px;
  color: var(--text-primary, #1a1a1a);
`;

// info 面板行后缀区域
export const PanelRowSuffix = styled.div`
  display: flex;
  min-width: 20%;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  font-size: 11px;
  color: var(--text-tertiary, #999);
`;

// info 面板行描述
export const PanelRowDescription = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info ===== 原有样式（保持兼容） =====

// info 旧版面板容器
export const PanelContainer = styled.div`
  min-width: 200px;
  max-width: 320px;
  max-height: 300px;
  overflow-y: auto;
  background: var(--card, #ffffff);
  border: 0.5px solid var(--border-color, #e5e7eb);
  border-radius: 10px;
  box-shadow: 0 8px 25px rgba(0, 0, 0, 0.12);
  padding: 4px;
  z-index: 1000;
  animation: ${panelSlideIn} 0.15s ease;
`;

// info 旧版面板标题
export const PanelTitle = styled.div`
  padding: 6px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-tertiary, #999);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-bottom: 0.5px solid var(--border-color, #e5e7eb);
  margin-bottom: 2px;
`;

// info 旧版面板项
export const PanelItem = styled.div<{ $selected: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  cursor: pointer;
  border-radius: 6px;
  background: ${({ $selected }) =>
    $selected ? 'var(--hover-bg, rgba(0,0,0,0.06))' : 'transparent'};
  transition: background 0.15s ease;

  &:hover {
    background: var(--hover-bg, rgba(0, 0, 0, 0.06));
  }
`;

// info 旧版面板图标
export const PanelIcon = styled.span`
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  color: var(--text-secondary, #666);
`;

// info 旧版面板标签
export const PanelLabel = styled.span`
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary, #1a1a1a);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info 旧版面板描述
export const PanelDesc = styled.span`
  font-size: 11px;
  color: var(--text-tertiary, #999);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-left: auto;
`;

// info 旧版空状态
export const EmptyText = styled.div`
  padding: 16px;
  text-align: center;
  font-size: 12px;
  color: var(--text-tertiary, #999);
`;