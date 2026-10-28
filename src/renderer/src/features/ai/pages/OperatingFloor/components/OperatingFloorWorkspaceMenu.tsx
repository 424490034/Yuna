// info OperatingFloor 工作区菜单：别名编辑、在文件管理器中显示、从侧栏移除
import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Spacing } from '../../../../../styles/Spacing';
import type { OperatingFloorWorkspaceMenu as MenuState } from '../types';

// info 全屏遮罩：点击任意空白处关闭菜单
const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1200;
`;

// info 菜单面板：坐标由宿主状态提供
const MenuPanel = styled.div<{ $top: number; $left: number }>`
  position: fixed;
  top: ${({ $top }) => `${$top}px`};
  left: ${({ $left }) => `${$left}px`};
  z-index: 1201;
  display: flex;
  flex-direction: column;
  min-width: 168px;
  padding: ${Spacing.XS};
  background: ${Color.LayoutContentBackground};
  border: 1px solid ${Color.BorderColor};
  border-radius: 8px;
  box-shadow: 0 8px 24px ${Color.BorderColorTwo};
`;

// info 菜单项
const MenuItem = styled.button`
  display: flex;
  align-items: center;
  width: 100%;
  padding: ${Spacing.XS} ${Spacing.SM};
  font-size: ${FontSize.Small};
  color: ${Color.TextPrimary};
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;

  &:hover {
    background: ${Color.CardBg};
  }
`;

// info 菜单属性
export interface OperatingFloorWorkspaceMenuProps {
  // info 菜单定位与目标
  menu: MenuState;
  // info 关闭菜单
  onClose: () => void;
  // info 进入别名编辑
  onRename: (path: string) => void;
  // info 在文件管理器中显示
  onReveal: (path: string) => void;
  // info 从侧栏移除
  onRemove: (path: string) => void;
}

// info 工作区菜单
export const OperatingFloorWorkspaceMenu: React.FC<OperatingFloorWorkspaceMenuProps> = ({
  menu,
  onClose,
  onRename,
  onReveal,
  onRemove,
}) => {
  if (!menu.path) {
    return null;
  }
  const path = menu.path;

  return (
    <>
      <Overlay data-testid="workspace-menu-overlay" onClick={onClose} />
      <MenuPanel
        role="menu"
        aria-label="工作区操作"
        $top={menu.top}
        $left={menu.left}
        onClick={(event) => event.stopPropagation()}
      >
        <MenuItem type="button" role="menuitem" onClick={() => onRename(path)}>
          重命名
        </MenuItem>
        <MenuItem type="button" role="menuitem" onClick={() => onReveal(path)}>
          在文件管理器中显示
        </MenuItem>
        <MenuItem type="button" role="menuitem" onClick={() => onRemove(path)}>
          从侧栏移除
        </MenuItem>
      </MenuPanel>
    </>
  );
};
