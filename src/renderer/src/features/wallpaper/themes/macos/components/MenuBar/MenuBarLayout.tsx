import styled, { css } from 'styled-components';
import {
  MenuBarPosition,
  isMenuBarHorizontalPosition,
} from '../../consts/menuBar';
import {
  MENU_BAR_HORIZONTAL_HEIGHT,
  MENU_BAR_VERTICAL_WIDTH,
} from '../../consts/layout';

export type MenuBarInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export const getMenuBarLayoutMode = (position: MenuBarPosition) =>
  isMenuBarHorizontalPosition(position) ? 'horizontal' : 'vertical';

/** 玻璃模糊（σ16 → blur 32px，饱和 1.65；WacOS backdrop.rs:104-106） */
const glassFilter = css`
  backdrop-filter: blur(32px) saturate(1.65);
  -webkit-backdrop-filter: blur(32px) saturate(1.65);
`;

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
  color: var(--wacos-menubar-fg-glass);
  /* info Tahoe Liquid Glass：亚克力 + 顶部薄纱 veil，无外描边（desenho.rs:190-217） */
  background-color: var(--wacos-menubar-veil);
  ${glassFilter}

  ${(p) => {
    if (p.$position === MenuBarPosition.Left) {
      return `
        top: 0;
        left: -${p.$taskbarInsets.left}px;
        bottom: 0;
        width: ${MENU_BAR_VERTICAL_WIDTH + p.$taskbarInsets.left}px;
        flex-direction: column;
      `;
    }

    if (p.$position === MenuBarPosition.Right) {
      return `
        top: 0;
        right: -${p.$taskbarInsets.right}px;
        bottom: 0;
        width: ${MENU_BAR_VERTICAL_WIDTH + p.$taskbarInsets.right}px;
        flex-direction: column;
      `;
    }

    if (p.$position === MenuBarPosition.Bottom) {
      return `
        left: 0;
        right: 0;
        bottom: ${p.$taskbarInsets.bottom}px;
        height: ${MENU_BAR_HORIZONTAL_HEIGHT}px;
        flex-direction: row;
        box-shadow: 0 -8px 24px var(--theme-shadow);
      `;
    }

    return `
      top: -${p.$taskbarInsets.top}px;
      left: 0;
      right: 0;
      height: ${MENU_BAR_HORIZONTAL_HEIGHT + p.$taskbarInsets.top}px;
      flex-direction: row;
    `;
  }}
`;

export const MenuBarContent = styled.div<{
  $position: MenuBarPosition;
  $taskbarInsets: MenuBarInsets;
}>`
  position: relative;
  z-index: 1;
  width: 100%;
  height: ${MENU_BAR_HORIZONTAL_HEIGHT}px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  gap: 12px;
  font-size: var(--wacos-menubar-size);
  font-weight: 500;
  padding: 0 10px;
  transform: translate3d(0, 0, 0);
  will-change: transform;

  ${(p) => {
    if (p.$position === MenuBarPosition.Left) {
      return `
        width: ${MENU_BAR_VERTICAL_WIDTH}px;
        height: 100%;
        flex-direction: column;
        justify-content: space-between;
        padding: 10px 8px;
        gap: 8px;
        transform: translate3d(${p.$taskbarInsets.left}px, 0, 0);
      `;
    }

    if (p.$position === MenuBarPosition.Right) {
      return `
        width: ${MENU_BAR_VERTICAL_WIDTH}px;
        height: 100%;
        flex-direction: column;
        justify-content: space-between;
        padding: 10px 8px;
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

export const MenuBarSection = styled.div<{ $position: MenuBarPosition }>`
  display: flex;
  align-items: center;
  gap: 2px;

  ${(p) =>
    isMenuBarHorizontalPosition(p.$position)
      ? ''
      : `
    flex-direction: column;
    gap: 8px;
    width: 100%;
  `}
`;

/** Tahoe 菜单栏高亮胶囊：insetX 1 / insetY 2 / radius (h-4)/2 / 描边 0.8px（menubar.rs:1430-1450） */
export const MenuBarHighlight = styled.button<{
  $active?: boolean;
  $position: MenuBarPosition;
}>`
  position: relative;
  display: inline-flex;
  align-items: center;
  height: calc(100% - 4px);
  margin: 2px 0;
  padding: 0 8px;
  border: 0;
  border-radius: ${(16 / 2) - 2}px;
  background: transparent;
  color: var(--wacos-menubar-fg-glass);
  font-size: var(--wacos-menubar-size);
  font-weight: 500;
  cursor: pointer;
  outline: none;
  transition:
    background-color 80ms ease-out,
    box-shadow 80ms ease-out;

  ${(p) =>
    p.$active
      ? `
    background: var(--wacos-menubar-highlight);
    box-shadow: 0 0 0 0.8px var(--wacos-menubar-highlight-stroke);
  `
      : `
    &:hover {
      background: var(--wacos-menubar-highlight);
      box-shadow: 0 0 0 0.8px var(--wacos-menubar-highlight-stroke);
    }
  `}

  ${(p) =>
    !isMenuBarHorizontalPosition(p.$position)
      ? `
    width: calc(100% - 4px);
    margin: 2px auto;
    height: auto;
    min-height: 26px;
    /* info 竖排胶囊全宽，图标需在胶囊内水平居中（外层槽位已 stretch） */
    justify-content: center;
  `
      : ''}
`;
