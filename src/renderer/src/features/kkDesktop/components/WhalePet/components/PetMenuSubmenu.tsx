/**
 * PetMenuSubmenu — 桌宠右键菜单飞出子菜单（固定定位，视口内翻转与滚动）。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { Radius } from '../../../../../styles/Radius';
import { menuScrollbarCss } from '../PetContextMenu.styles';
import { computeSubMenuPosition, type MenuAnchorRect, type SubMenuPosition } from '../utils/menuPlacement';

/** 子菜单默认宽度（紧凑版） */
const SUBMENU_WIDTH = 164;

/** 子菜单面板（border-box 防止底部被裁切） */
const SubMenuPanel = styled.div<{ $left: number; $top: number; $maxHeight: number }>`
  position: fixed;
  left: ${({ $left }) => $left}px;
  top: ${({ $top }) => $top}px;
  max-height: ${({ $maxHeight }) => $maxHeight}px;
  width: ${SUBMENU_WIDTH}px;
  overflow-y: auto;
  box-sizing: border-box;
  padding: 4px;
  border: 1px solid ${Color.BorderPrimary};
  border-radius: ${Radius.Large};
  background: ${Color.BackgroundPrimary};
  color: ${Color.TextPrimary};
  box-shadow: 0 12px 32px ${Color.CardHoverShadow};
  z-index: 902;
  pointer-events: auto;
  -webkit-app-region: no-drag;
  ${menuScrollbarCss}
`;

/** 组件入参 */
export interface PetMenuSubmenuProps {
  /** 触发项实测矩形 */
  anchor: MenuAnchorRect;
  /** 鼠标进入子菜单（取消父级延迟关闭） */
  onMouseEnter: () => void;
  /** 鼠标离开子菜单（安排延迟关闭） */
  onMouseLeave: () => void;
  /** 子菜单内容 */
  children: React.ReactNode;
}

/** 飞出子菜单 */
export const PetMenuSubmenu: React.FC<PetMenuSubmenuProps> = ({
  anchor,
  onMouseEnter,
  onMouseLeave,
  children,
}) => {
  /** 面板引用 */
  const panelRef = useRef<HTMLDivElement>(null);
  /** 避让后的落点 */
  const [position, setPosition] = useState<SubMenuPosition>(() =>
    computeSubMenuPosition({ anchor, width: SUBMENU_WIDTH, height: 0, viewport: { width: window.innerWidth, height: window.innerHeight } }),
  );

  /** 实测尺寸后重新计算落点（避免子菜单溢出视口） */
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) {
      return;
    }
    const rect = panel.getBoundingClientRect();
    setPosition(
      computeSubMenuPosition({
        anchor,
        width: rect.width || SUBMENU_WIDTH,
        height: rect.height,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      }),
    );
  }, [anchor, children]);

  /** 窗口尺寸变化时重新避让 */
  useEffect(() => {
    const handleResize = (): void => {
      const panel = panelRef.current;
      if (!panel) {
        return;
      }
      const rect = panel.getBoundingClientRect();
      setPosition(
        computeSubMenuPosition({
          anchor,
          width: rect.width || SUBMENU_WIDTH,
          height: rect.height,
          viewport: { width: window.innerWidth, height: window.innerHeight },
        }),
      );
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [anchor]);

  return (
    <SubMenuPanel
      ref={panelRef}
      $left={position.left}
      $top={position.top}
      $maxHeight={position.maxHeight}
      data-pet-hit
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </SubMenuPanel>
  );
};
