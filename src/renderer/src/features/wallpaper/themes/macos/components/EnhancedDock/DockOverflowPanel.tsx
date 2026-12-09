import { AnimatePresence, motion } from 'framer-motion';
import React, { ReactNode } from 'react';
import styled from 'styled-components';
import { DockPosition } from '../../consts/dock';

type DockOverflowPanelProps = {
  // info 是否展开
  open: boolean;
  // info Dock停靠位置
  dockPosition: DockPosition;
  // info 面板内容
  children: ReactNode;
};

// info Dock溢出收纳浮框
export const DockOverflowPanel = ({
  open,
  dockPosition,
  children,
}: DockOverflowPanelProps) => {
  return (
    <AnimatePresence>
      {open && (
        <PanelContainer
          id="dock-overflow-panel"
          role="dialog"
          aria-modal="false"
          aria-label="收纳的Dock应用"
          $dockPosition={dockPosition}
          initial={{
            opacity: 0,
            scale: 0.96,
            x:
              dockPosition === DockPosition.Right
                ? 12
                : dockPosition === DockPosition.Left
                  ? -12
                  : 0,
            y:
              dockPosition === DockPosition.Bottom
                ? 12
                : dockPosition === DockPosition.Top
                  ? -12
                  : 0,
          }}
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          exit={{
            opacity: 0,
            scale: 0.98,
            x:
              dockPosition === DockPosition.Right
                ? 8
                : dockPosition === DockPosition.Left
                  ? -8
                  : 0,
            y:
              dockPosition === DockPosition.Bottom
                ? 8
                : dockPosition === DockPosition.Top
                  ? -8
                  : 0,
          }}
          transition={{
            opacity: { duration: 0.08, ease: [0, 0, 0.58, 1] as const },
            scale: { duration: 0.3, ease: [0.16, 1, 0.3, 1] as const },
          }}
        >
          <PanelGlassBackground />
          <PanelReflection />
          <PanelContent data-dock-position={dockPosition}>{children}</PanelContent>
        </PanelContainer>
      )}
    </AnimatePresence>
  );
};

// info 溢出浮框容器
const PanelContainer = styled(motion.div)<{ $dockPosition: DockPosition }>`
  position: absolute;
  z-index: 2;
  max-width: calc(100vw - 32px);

  ${(p) => {
    if (p.$dockPosition === DockPosition.Left) {
      return `
        left: calc(100% + 12px);
        top: 0;
        transform-origin: top left;
      `;
    }

    if (p.$dockPosition === DockPosition.Right) {
      return `
        right: calc(100% + 12px);
        top: 0;
        transform-origin: top right;
      `;
    }

    if (p.$dockPosition === DockPosition.Top) {
      return `
        right: 0;
        top: calc(100% + 12px);
        transform-origin: top right;
      `;
    }

    return `
      right: 0;
      bottom: calc(100% + 12px);
      transform-origin: bottom right;
    `;
  }}
`;

// info 溢出浮框玻璃背景（同 Dock 底板：Tahoe 玻璃 + rim）
const PanelGlassBackground = styled.div`
  position: absolute;
  inset: 0;
  backdrop-filter: blur(32px) saturate(1.65);
  -webkit-backdrop-filter: blur(32px) saturate(1.65);
  border-radius: var(--wacos-dock-plate-radius, 19.2px);
  border: 1px solid var(--wacos-rim-outer);
  box-shadow:
    inset 0 0 0 1px var(--wacos-rim-ambient),
    var(--wacos-shadow-popup);
  background-color: var(--wacos-dock-glass);
`;

// info 溢出浮框反射效果
const PanelReflection = styled.div`
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to top,
    transparent,
    rgba(255, 255, 255, 0.04),
    rgba(255, 255, 255, 0.08)
  );
  border-radius: var(--wacos-dock-plate-radius, 19.2px);
  pointer-events: none;
`;

// info 溢出浮框内容区域
const PanelContent = styled.div`
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 12px 16px;
  max-width: calc(100vw - 32px);
  overflow-x: auto;
  overflow-y: visible;

  flex-direction: row;

  &[data-dock-position='left'],
  &[data-dock-position='right'] {
    flex-direction: column;
    align-items: center;
    max-height: calc(100vh - 32px);
    overflow-x: visible;
    overflow-y: auto;
  }

  &::-webkit-scrollbar {
    width: 4px;
    height: 4px;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.24);
  }
`;
