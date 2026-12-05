/**
 * PetContextMenu.styles — 桌宠右键菜单主面板与菜单行外观。
 */
import styled, { css } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';

/** 浮层细滚动条（主菜单与子菜单共用） */
export const menuScrollbarCss = css`
  scrollbar-width: thin;
  scrollbar-color: ${Color.ScrollbarThumb} transparent;
  overscroll-behavior: contain;

  &::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: ${Radius.Full};
    background: ${Color.ScrollbarThumb};
  }

  &::-webkit-scrollbar-thumb:hover {
    background: ${Color.ScrollbarThumbHover};
  }
`;

/** 菜单浮层（覆盖窗口接收外部点击关闭） */
export const MenuOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 900;
  -webkit-app-region: no-drag;
`;

/** 主菜单面板（限制最大高度，超出内部滚动） */
export const MenuPanel = styled.div<{ $left: number; $top: number; $maxHeight: number }>`
  position: fixed;
  left: ${({ $left }) => $left}px;
  top: ${({ $top }) => $top}px;
  max-height: ${({ $maxHeight }) => $maxHeight}px;
  overflow-y: auto;
  min-width: 172px;
  padding: 6px;
  border: 1px solid ${Color.BorderPrimary};
  border-radius: ${Radius.Large};
  background: ${Color.BackgroundPrimary};
  color: ${Color.TextPrimary};
  box-shadow: 0 12px 32px ${Color.CardHoverShadow};
  z-index: 901;
  -webkit-app-region: no-drag;
  ${menuScrollbarCss}
`;

/** 菜单项行 */
export const MenuItemRow = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-width: 0;
  min-height: 32px;
  box-sizing: border-box;
  padding: 8px 10px;
  border: none;
  border-radius: ${Radius.Small};
  background: transparent;
  color: ${Color.TextPrimary};
  font-size: ${FontSize.Menu};
  font-weight: ${FontWeight.Medium};
  line-height: 18px;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    color 120ms ease;

  &:hover:not(:disabled) {
    background: ${Color.PrimaryLight};
  }

  &:focus-visible {
    outline: 1px solid ${Color.Primary};
    outline-offset: -1px;
  }

  &:disabled {
    color: ${Color.TextGray};
    cursor: not-allowed;
  }
`;

/** 素材包子菜单项 */
export const PackItemRow = styled(MenuItemRow)<{ $active: boolean }>`
  padding-left: 24px;
  color: ${({ $active }) => ($active ? Color.TextPrimary : Color.TextSecondary)};
  font-weight: ${({ $active }) => ($active ? FontWeight.SemiBold : FontWeight.Regular)};
`;

/** 子菜单箭头 */
export const SubmenuArrow = styled.span`
  flex: 0 0 auto;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
`;

/** 分隔线 */
export const MenuDivider = styled.div`
  height: 1px;
  margin: 6px 8px;
  background: ${Color.BorderPrimary};
`;
