import * as ContextMenu from '@radix-ui/react-context-menu';
import styled from 'styled-components';

// info 菜单行高
export const MacContextMenuRowHeight = 28;

// info 菜单内容容器
export const MenuContent = styled.div<{
  $left: number;
  $top: number;
  $width: number;
  $maxHeight?: number;
  $zIndex?: number;
}>`
  position: fixed;
  left: ${({ $left }) => $left}px;
  top: ${({ $top }) => $top}px;
  bottom: auto;
  z-index: ${({ $zIndex }) => $zIndex ?? 10000};
  width: ${({ $width }) => $width}px;
  min-width: ${({ $width }) => $width}px;
  max-width: ${({ $width }) => $width}px;
  height: auto;
  min-height: 0;
  max-height: ${({ $maxHeight }) =>
    $maxHeight ? `${$maxHeight}px` : 'max-content'};
  display: inline-flex;
  flex-direction: column;
  align-items: stretch;
  overflow-y: ${({ $maxHeight }) => ($maxHeight ? 'auto' : 'visible')};
  overflow-x: visible;
  padding: 4px;
  border: 1px solid var(--theme-glass-border);
  border-radius: 8px;
  color: var(--theme-text-primary);
  background: var(--theme-glass-bg);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);
  backdrop-filter: var(--theme-glass-backdrop) saturate(1.2);
  -webkit-backdrop-filter: var(--theme-glass-backdrop) saturate(1.2);
  user-select: none;

  .menuopt {
    width: 100%;
    height: ${MacContextMenuRowHeight}px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    border: 0;
    border-radius: 4px;
    margin: 6px 0;
    padding: 4px 6px;
    color: var(--theme-text-primary);
    background: transparent;
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    text-align: left;
    cursor: pointer;
    outline: none;
  }

  .menuopt:hover {
    background: var(--theme-component-hover);
  }

  .menuopt:disabled {
    cursor: not-allowed;
    opacity: 0.48;
  }

  .ckopt {
    width: 16px;
    flex-shrink: 0;
    text-align: center;
    opacity: 0.9;
  }

  .nopt {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sub-arrow {
    flex-shrink: 0;
    padding-left: 12px;
    opacity: 0.72;
  }

  .menuhr {
    height: 1px;
    margin: 4px 0;
    background: var(--theme-component-divider);
  }
`;

// info 子菜单内容容器
export const MenuSubContent = styled(ContextMenu.SubContent)<{
  $width: number;
  $maxHeight?: number;
}>`
  z-index: 10001;
  min-width: ${({ $width }) => $width}px;
  max-width: ${({ $width }) => $width}px;
  max-height: ${({ $maxHeight }) => ($maxHeight ? `${$maxHeight}px` : '320px')};
  overflow-y: auto;
  overflow-x: visible;
  padding: 4px;
  border: 1px solid var(--theme-glass-border);
  border-radius: 8px;
  color: var(--theme-text-primary);
  background: var(--theme-glass-bg);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);
  backdrop-filter: var(--theme-glass-backdrop) saturate(1.2);
  -webkit-backdrop-filter: var(--theme-glass-backdrop) saturate(1.2);
`;

// info 菜单项基础样式
export const menuItemStyles = `
  width: 100%;
  height: ${MacContextMenuRowHeight}px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  border: 0;
  border-radius: 4px;
  margin: 6px 0;
  padding: 4px 6px;
  color: var(--theme-text-primary);
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  text-align: left;
  cursor: pointer;
  outline: none;

  &[data-highlighted] {
    background: var(--theme-component-hover);
  }

  &[data-disabled] {
    cursor: not-allowed;
    opacity: 0.48;
  }
`;

// info 普通菜单项
export const MenuItem = styled(ContextMenu.Item)`
  ${menuItemStyles}
`;

// info 选中菜单项
export const MenuCheckboxItem = styled(ContextMenu.CheckboxItem)`
  ${menuItemStyles}
`;

// info 子菜单触发项
export const MenuSubTrigger = styled(ContextMenu.SubTrigger)`
  ${menuItemStyles}
`;

// info 菜单分割线
export const MenuSeparator = styled(ContextMenu.Separator)`
  height: 1px;
  margin: 4px 0;
  background: var(--theme-component-divider);
`;

// info 菜单选中标记槽位
export const MenuItemIndicator = styled(ContextMenu.ItemIndicator)`
  width: 16px;
  flex-shrink: 0;
  text-align: center;
`;

// info 菜单项内容布局
export const MenuItemContent = styled.span`
  min-width: 0;
  width: 100%;
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
`;

// info 菜单选中标记
export const CheckMark = styled.span`
  width: 16px;
  flex-shrink: 0;
  text-align: center;
  opacity: 0.9;
`;

// info 菜单文本
export const MenuLabel = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 子菜单箭头
export const SubMenuArrow = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding-left: 12px;
  padding-right: 20px;
  opacity: 0.72;
`;

// info 组件面板容器
export const ComponentPanelWrap = styled.div<{
  $left?: number;
  $right?: number;
  $top: number;
  $width: number;
}>`
  position: fixed;
  top: ${({ $top }) => $top}px;
  left: ${({ $left }) => ($left === undefined ? 'auto' : `${$left}px`)};
  right: ${({ $right }) => ($right === undefined ? 'auto' : `${$right}px`)};
  z-index: 10002;
  min-width: ${({ $width }) => $width}px;
  max-width: 360px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  border: 1px solid var(--theme-glass-border);
  border-radius: 8px;
  padding: 6px;
  background: var(--theme-glass-bg);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.24);
  backdrop-filter: var(--theme-glass-backdrop) saturate(1.2);
  -webkit-backdrop-filter: var(--theme-glass-backdrop) saturate(1.2);
`;
