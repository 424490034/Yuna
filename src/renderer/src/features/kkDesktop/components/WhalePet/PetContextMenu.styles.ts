/**
 * PetContextMenu.styles — 桌宠右键菜单主面板与菜单行外观。
 */
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { Radius } from '../../../../styles/Radius';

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
  min-width: 148px;
  padding: 6px;
  border-radius: ${Radius.Large};
  background: ${Color.EdgeMenuBackground};
  box-shadow: 0 8px 28px ${Color.EdgeShadow};
  z-index: 901;
  -webkit-app-region: no-drag;
`;

/** 菜单项行 */
export const MenuItemRow = styled.button`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 7px 10px;
  border: none;
  border-radius: ${Radius.Small};
  background: transparent;
  color: ${Color.IconColor};
  font-size: ${FontSize.Small};
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: ${Color.EdgeWhiteAlpha08};
  }

  &:disabled {
    color: ${Color.DisableColor};
    cursor: not-allowed;
  }
`;

/** 素材包子菜单项 */
export const PackItemRow = styled(MenuItemRow)<{ $active: boolean }>`
  padding-left: 22px;
  opacity: ${({ $active }) => ($active ? 1 : 0.72)};
`;

/** 子菜单箭头 */
export const SubmenuArrow = styled.span`
  flex: 0 0 auto;
  color: ${Color.TextDesc};
  font-size: ${FontSize.XXSmall};
`;

/** 分隔线 */
export const MenuDivider = styled.div`
  height: 1px;
  margin: 5px 8px;
  background: ${Color.EdgeWhiteAlpha10};
`;
