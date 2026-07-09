import styled from 'styled-components';
import {
  MenuBarPosition,
  isMenuBarHorizontalPosition,
} from '../../consts/menuBar';

// info 菜单栏内边距类型
export type MenuBarInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

// info 根据菜单位置获取布局方向
export const getMenuBarLayoutMode = (position: MenuBarPosition) =>
  isMenuBarHorizontalPosition(position) ? 'horizontal' : 'vertical';

// info 菜单栏外壳容器
export const MenuBarShell = styled.div<{
  $position: MenuBarPosition;
  $taskbarInsets: MenuBarInsets;
}>`
  position: absolute;
  z-index: 60;
  display: flex;
  box-sizing: border-box;
  overflow: visible;
  pointer-events: auto;
  background-color: var(--theme-glass-bg);
  backdrop-filter: var(--theme-glass-backdrop);
  border: 1px solid var(--theme-glass-border);

  ${(p) => {
    if (p.$position === MenuBarPosition.Left) {
      return `
        top: 0;
        left: -${p.$taskbarInsets.left}px;
        bottom: 0;
        width: ${72 + p.$taskbarInsets.left}px;
        flex-direction: column;
        border-right-width: 1px;
        border-bottom-width: 0;
      `;
    }

    if (p.$position === MenuBarPosition.Right) {
      return `
        top: 0;
        right: -${p.$taskbarInsets.right}px;
        bottom: 0;
        width: ${72 + p.$taskbarInsets.right}px;
        flex-direction: column;
        border-left-width: 1px;
        border-bottom-width: 0;
      `;
    }

    if (p.$position === MenuBarPosition.Bottom) {
      return `
        left: 0;
        right: 0;
        bottom: ${p.$taskbarInsets.bottom}px;
        height: 32px;
        flex-direction: row;
        border-top-width: 1px;
        border-bottom-width: 0;
        box-shadow:
          inset 0 1px 0 var(--theme-window-highlight),
          0 -12px 28px var(--theme-shadow);
      `;
    }

    return `
      top: -${p.$taskbarInsets.top}px;
      left: 0;
      right: 0;
      height: ${32 + p.$taskbarInsets.top}px;
      flex-direction: row;
      border-bottom-width: 1px;
    `;
  }}
`;

// info 菜单栏内容容器
export const MenuBarContent = styled.div<{
  $position: MenuBarPosition;
  $taskbarInsets: MenuBarInsets;
}>`
  position: relative;
  z-index: 1;
  width: 100%;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  gap: 12px;
  padding: 0 16px;
  transform: translate3d(0, 0, 0);
  will-change: transform;

  ${(p) => {
    if (p.$position === MenuBarPosition.Left) {
      return `
        width: 72px;
        height: 100%;
        flex-direction: column;
        justify-content: space-between;
        padding: 12px 8px;
        gap: 8px;
        transform: translate3d(${p.$taskbarInsets.left}px, 0, 0);
      `;
    }

    if (p.$position === MenuBarPosition.Right) {
      return `
        width: 72px;
        height: 100%;
        flex-direction: column;
        justify-content: space-between;
        padding: 12px 8px;
        gap: 8px;
        transform: translate3d(-${p.$taskbarInsets.right}px, 0, 0);
      `;
    }

    if (p.$position === MenuBarPosition.Bottom) {
      return '';
    }

    return `
      transform: translate3d(0, ${p.$taskbarInsets.top}px, 0);
    `;
  }}
`;

// info 菜单栏分区容器
export const MenuBarSection = styled.div<{ $position: MenuBarPosition }>`
  display: flex;
  align-items: center;
  gap: 12px;

  ${(p) =>
    isMenuBarHorizontalPosition(p.$position)
      ? ''
      : `
    flex-direction: column;
    gap: 10px;
    width: 100%;
  `}
`;
