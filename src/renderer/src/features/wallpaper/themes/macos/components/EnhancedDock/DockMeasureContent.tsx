import React from 'react';
import styled from 'styled-components';
import {
  DockPosition,
  IconSize,
  isHorizontalDockPosition,
} from '../../consts/dock';
import { DockSeparator } from './DockSeparator';
import { DOCK_ICON_CONTAINER_WIDTH } from './consts';

type DockMeasureContentProps = {
  // info Yuan固定应用数量
  yuanDockCount: number;
  // info 快捷应用数量
  quickDockCount: number;
  // info 临时应用数量
  temporaryDockCount: number;
  // info 图标尺寸
  iconSize: IconSize;
  // info Dock停靠位置
  dockPosition: DockPosition;
  // info 是否启用KKOrb
  kkOrbEnabled: boolean;
  // info 测量模式
  mode: 'full' | 'fixed-with-trigger';
};

// info Dock隐藏测量内容
export const DockMeasureContent = ({
  yuanDockCount,
  quickDockCount,
  temporaryDockCount,
  iconSize,
  dockPosition,
  kkOrbEnabled,
  mode,
}: DockMeasureContentProps) => {
  const shouldShowTrigger = mode === 'fixed-with-trigger';
  const hasOverflowArea = quickDockCount > 0 || temporaryDockCount > 0 || shouldShowTrigger;
  const totalMeasureCount = yuanDockCount + quickDockCount + temporaryDockCount;

  return (
    <MeasureContent $dockPosition={dockPosition}>
      {Array.from({ length: totalMeasureCount }).map((_, index) => (
        <MeasureIcon key={index} $iconSize={iconSize} />
      ))}

      {(hasOverflowArea || kkOrbEnabled) && (
        <DockSeparator dockPosition={dockPosition} />
      )}

      {shouldShowTrigger && <MeasureTrigger $iconSize={iconSize} />}

      {kkOrbEnabled && hasOverflowArea && (
        <DockSeparator dockPosition={dockPosition} />
      )}

      {kkOrbEnabled && <MeasureOrb $iconSize={iconSize} />}
    </MeasureContent>
  );
};

// info 测量内容区域
const MeasureContent = styled.div<{ $dockPosition: DockPosition }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
  gap: 8px;

  ${(p) =>
    !isHorizontalDockPosition(p.$dockPosition)
      ? `
    flex-direction: column;
    padding: 16px 12px;
  `
      : ''}
`;

// info 测量图标占位
const MeasureIcon = styled.div<{ $iconSize: IconSize }>`
  width: ${(props) => DOCK_ICON_CONTAINER_WIDTH[props.$iconSize]}px;
  height: ${(props) => DOCK_ICON_CONTAINER_WIDTH[props.$iconSize]}px;
`;

// info 测量触发器占位
const MeasureTrigger = styled.div<{ $iconSize: IconSize }>`
  width: ${(props) => DOCK_ICON_CONTAINER_WIDTH[props.$iconSize]}px;
  height: ${(props) => DOCK_ICON_CONTAINER_WIDTH[props.$iconSize]}px;
`;

// info KKOrb测量占位
const MeasureOrb = styled.div<{ $iconSize: IconSize }>`
  width: ${(props) => DOCK_ICON_CONTAINER_WIDTH[props.$iconSize]}px;
  height: ${(props) => DOCK_ICON_CONTAINER_WIDTH[props.$iconSize]}px;
`;
