import { motion } from 'framer-motion';
import React from 'react';
import styled from 'styled-components';
import { Icon } from '../../../../../../components/General';
import {
  DockPosition,
  IconSize,
  isHorizontalDockPosition,
} from '../../consts/dock';
import { DOCK_ICON_IMAGE_WIDTH, DOCK_ICON_SIZE_CLASSES } from './consts';

type DockOverflowTriggerProps = {
  // info 图标尺寸
  iconSize: IconSize;
  // info Dock停靠位置
  dockPosition: DockPosition;
  // info 是否展开
  expanded: boolean;
  // info 点击回调
  onClick: () => void;
  // info 收纳数量
  count: number;
};

// info Dock溢出收纳入口
export const DockOverflowTrigger = ({
  iconSize,
  dockPosition,
  expanded,
  onClick,
  count,
}: DockOverflowTriggerProps) => {
  return (
    <TriggerButton
      type="button"
      className={`${DOCK_ICON_SIZE_CLASSES[iconSize]} relative group transition-all duration-300 ease-in-out`}
      $dockPosition={dockPosition}
      aria-label="展开收纳的Dock应用"
      aria-expanded={expanded}
      aria-controls="dock-overflow-panel"
      title="更多应用"
      whileHover={
        isHorizontalDockPosition(dockPosition)
          ? { scale: 1.08, y: dockPosition === DockPosition.Top ? 3 : -3 }
          : { scale: 1.08, x: dockPosition === DockPosition.Left ? 3 : -3 }
      }
      whileTap={{ scale: 0.94 }}
      onClick={onClick}
    >
      <TriggerIconWrapper $expanded={expanded}>
        <Icon
          className="dskIcon prtclk"
          src="shareFolder"
          pr
          width={DOCK_ICON_IMAGE_WIDTH[iconSize]}
          menu="app"
        />
      </TriggerIconWrapper>

      {count > 0 && (
        <TriggerBadge $dockPosition={dockPosition}>{count}</TriggerBadge>
      )}
      <TriggerHoverOverlay />
    </TriggerButton>
  );
};

// info 收纳入口按钮
const TriggerButton = styled(motion.button)<{ $dockPosition: DockPosition }>`
  position: relative;
  border: 0;
  padding: 0;
  cursor: pointer;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  outline: none;

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--theme-accent);
    border-radius: 16px;
  }
`;

// info 收纳入口图标包裹
const TriggerIconWrapper = styled.div<{ $expanded: boolean }>`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  background: ${(props) =>
    props.$expanded ? 'rgba(255, 255, 255, 0.18)' : 'transparent'};
  box-shadow: ${(props) =>
    props.$expanded ? '0 8px 24px rgba(0, 0, 0, 0.22)' : 'none'};
  transition:
    background 0.2s ease,
    box-shadow 0.2s ease;
`;

// info 收纳数量角标
const TriggerBadge = styled.span<{ $dockPosition: DockPosition }>`
  position: absolute;
  right: ${(p) => (p.$dockPosition === DockPosition.Right ? 'auto' : '-2px')};
  left: ${(p) => (p.$dockPosition === DockPosition.Right ? '-2px' : 'auto')};
  top: ${(p) =>
    p.$dockPosition === DockPosition.Bottom ||
    p.$dockPosition === DockPosition.Left ||
    p.$dockPosition === DockPosition.Right
      ? '-4px'
      : 'auto'};
  bottom: ${(p) => (p.$dockPosition === DockPosition.Top ? '-4px' : 'auto')};
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--theme-accent);
  color: #fff;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.24);
`;

// info 收纳入口悬停光效
const TriggerHoverOverlay = styled.div`
  position: absolute;
  inset: 0;
  border-radius: 16px;
  opacity: 0;
  pointer-events: none;
  background: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.28),
    rgba(255, 255, 255, 0.02)
  );
  transition: opacity 0.2s ease;

  .group:hover & {
    opacity: 1;
  }
`;
