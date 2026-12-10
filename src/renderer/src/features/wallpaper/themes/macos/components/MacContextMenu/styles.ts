import * as ContextMenu from '@radix-ui/react-context-menu';
import styled from 'styled-components';

/**
 * WacOS Tahoe 菜单度量（comum/src/ctxmenu.rs:850-924）：
 * - 条目高 24、分隔高 11、上下内边距 pad_y 5、左右内缩 inset 5
 * - 菜单卡片圆角 12、菜单项高亮圆角 8
 * - 高亮 = 强调色 rgb(0,99,224)（ctxmenu.rs:1910），hover 无淡入
 * - 文本 13pt；禁用/快捷键 0.30；分隔线左右各内缩 inset+5
 * - 背景 Tahoe 玻璃：暗 rgba(42,42,44,0.85) / 亮 rgba(245,245,246,0.77)
 */

// info 菜单行高（item_h=24，含上下 2px 呼吸后仍以 24 为准）
export const MacContextMenuRowHeight = 24;

// info 菜单内容容器
export const MenuContent = styled.div<{ $left: number; $top: number; $width: number; $maxHeight?: number; $zIndex?: number }>`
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
  max-height: ${({ $maxHeight }) => ($maxHeight ? `${$maxHeight}px` : 'max-content')};
  display: inline-flex;
  flex-direction: column;
  align-items: stretch;
  overflow-y: ${({ $maxHeight }) => ($maxHeight ? 'auto' : 'visible')};
  overflow-x: visible;
  /* pad_y 5 + inset 5（ctxmenu.rs:883-898） */
  padding: 5px;
  border: 1px solid var(--wacos-rim-outer);
  border-radius: 12px;
  color: var(--wacos-text-primary);
  /* info 不用 backdrop-filter：菜单每次新建都会采样壁纸视频做模糊，低配 GPU 会整窗假死 1-3s */
  background: var(--wacos-menu-glass);
  box-shadow: var(--wacos-shadow-menu);
  -webkit-app-region: no-drag;
  user-select: none;

  .menuopt {
    width: 100%;
    height: ${MacContextMenuRowHeight}px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    border: 0;
    border-radius: 8px;
    margin: 1px 0;
    padding: 0 9px;
    color: var(--wacos-text-primary);
    background: transparent;
    font-size: var(--wacos-menu-item-size);
    font-weight: 400;
    line-height: 1;
    text-align: left;
    cursor: pointer;
    outline: none;
    /* WacOS：菜单项 hover 无淡入，瞬时高亮（ctxmenu.rs:1686-1687） */
    transition: none;
  }

  .menuopt:hover {
    background: var(--wacos-accent-selection);
    color: #fff;
  }

  /* info WacOS 子菜单展开时父项保持高亮（ctxmenu.rs:1674-1681） */
  .menuopt.menuopt-open {
    background: var(--wacos-accent-selection);
    color: #fff;
  }

  /* info WacOS 选中行 blink：50ms 灭 + 50ms 亮闪一次（ctxmenu.rs:2034-2048） */
  .menuopt-blink {
    animation: wacos-menu-blink 100ms linear both;
  }

  @keyframes wacos-menu-blink {
    0%,
    49.9% {
      background: transparent;
      color: var(--wacos-text-primary);
    }
    50%,
    100% {
      background: var(--wacos-accent-selection);
      color: #fff;
    }
  }

  .menuopt:disabled {
    cursor: not-allowed;
    opacity: 0.3;
  }

  .menuopt:disabled:hover {
    background: transparent;
    color: var(--wacos-text-primary);
  }

  .ckopt {
    width: 21px;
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
    margin: 5px 10px;
    background: var(--wacos-separator-menu);
  }
`;

// info 子菜单内容容器
export const MenuSubContent = styled(ContextMenu.SubContent)<{ $width: number; $maxHeight?: number }>`
  z-index: 10001;
  min-width: ${({ $width }) => $width}px;
  max-width: ${({ $width }) => $width}px;
  max-height: ${({ $maxHeight }) => ($maxHeight ? `${$maxHeight}px` : '320px')};
  overflow-y: auto;
  overflow-x: visible;
  padding: 5px;
  border: 1px solid var(--wacos-rim-outer);
  border-radius: 12px;
  color: var(--wacos-text-primary);
  /* info 同上：避免模糊采样壁纸导致菜单打开时卡顿 */
  background: var(--wacos-menu-glass);
  box-shadow: var(--wacos-shadow-menu);
  -webkit-app-region: no-drag;
`;

// info 菜单项基础样式
export const menuItemStyles = `
  width: 100%;
  height: ${MacContextMenuRowHeight}px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  border: 0;
  border-radius: 8px;
  margin: 1px 0;
  padding: 0 9px;
  color: var(--wacos-text-primary);
  background: transparent;
  font-size: var(--wacos-menu-item-size);
  font-weight: 400;
  line-height: 1;
  text-align: left;
  cursor: pointer;
  outline: none;

  &[data-highlighted] {
    background: var(--wacos-accent-selection);
    color: #fff;
  }

  &[data-disabled] {
    cursor: not-allowed;
    opacity: 0.3;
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
  margin: 5px 10px;
  background: var(--wacos-separator-menu);
`;

// info 菜单选中标记槽位
export const MenuItemIndicator = styled(ContextMenu.ItemIndicator)`
  width: 21px;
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
  width: 21px;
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
export const ComponentPanelWrap = styled.div<{ $left?: number; $right?: number; $top: number; $width: number }>`
  position: fixed;
  top: ${({ $top }) => $top}px;
  left: ${({ $left }) => ($left === undefined ? 'auto' : `${$left}px`)};
  right: ${({ $right }) => ($right === undefined ? 'auto' : `${$right}px`)};
  z-index: 10002;
  min-width: ${({ $width }) => $width}px;
  max-width: 360px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  border: 1px solid var(--wacos-rim-outer);
  border-radius: 12px;
  padding: 5px;
  /* info 同上：避免模糊采样壁纸导致菜单打开时卡顿 */
  background: var(--wacos-menu-glass);
  box-shadow: var(--wacos-shadow-menu);
  -webkit-app-region: no-drag;
`;
