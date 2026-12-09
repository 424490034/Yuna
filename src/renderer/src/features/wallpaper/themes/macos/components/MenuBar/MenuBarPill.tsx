/**
 * 菜单栏状态项胶囊按钮（WacOS menubar.rs:1430-1450）。
 *
 * Tahoe 高亮胶囊：insetX 1 / insetY 2 / 半径 (h-4)/2，
 * 填充 暗 白0.24 / 亮 白0.55，描边 0.8px 白0.18/0.45。
 * 图标颜色 暗 白0.96 / 亮 黑0.90（Liquid Glass 无底前景，desenho.rs:190）。
 * hover/激活高亮瞬时切换（菜单项 hover 无淡入）。
 */
import React from 'react';
import styled from 'styled-components';

const PillButton = styled.button<{ $active: boolean }>`
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  min-width: 26px;
  padding: 0 4px;
  border: 0;
  border-radius: 13px;
  background: transparent;
  color: var(--wacos-menubar-fg-glass);
  cursor: pointer;
  outline: none;
  /* info 菜单栏项 hover 瞬时高亮（menus.rs:987-988） */
  transition: none;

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
`;

type MenuBarPillProps = {
  /** 当前弹窗打开时保持高亮 */
  active?: boolean;
  title?: string;
  ariaLabel?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onDoubleClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onMouseEnter?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onMouseLeave?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  anchorRef?: React.Ref<HTMLButtonElement>;
  children?: React.ReactNode;
  className?: string;
};

export const MenuBarPill: React.FC<MenuBarPillProps> = ({
  active = false,
  title,
  ariaLabel,
  onClick,
  onDoubleClick,
  onMouseEnter,
  onMouseLeave,
  anchorRef,
  children,
  className,
}) => (
  <PillButton
    ref={anchorRef}
    type="button"
    $active={active}
    title={title}
    aria-label={ariaLabel}
    onClick={onClick}
    onDoubleClick={onDoubleClick}
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    className={className}
  >
    {children}
  </PillButton>
);
