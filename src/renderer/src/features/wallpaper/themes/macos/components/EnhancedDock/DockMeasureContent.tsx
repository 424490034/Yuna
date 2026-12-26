import React from 'react';
import styled from 'styled-components';
import {
  DockPosition,
  IconSize,
  isHorizontalDockPosition,
} from '../../consts/dock';
import { DockSeparator } from './DockSeparator';
import {
  DOCK_CONTENT_PADDING,
  DOCK_ICON_CONTAINER_WIDTH,
  DOCK_ITEM_GAP,
  DOCK_ORB_BASE_SIZE,
} from './consts';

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
  // info KKOrb是否固定定位
  kkOrbFixedPositionEnabled: boolean;
};

// info Dock隐藏测量内容：与真实Dock保持相同内边距、间距和子项顺序
export const DockMeasureContent = ({
  yuanDockCount,
  quickDockCount,
  temporaryDockCount,
  iconSize,
  dockPosition,
  kkOrbEnabled,
  kkOrbFixedPositionEnabled,
}: DockMeasureContentProps) => {
  // info 基准图标容器尺寸
  const tileSize = DOCK_ICON_CONTAINER_WIDTH[iconSize];
  // info 基准流体球尺寸
  const orbSize = DOCK_ORB_BASE_SIZE[iconSize];
  // info 是否存在可收纳应用分组
  const hasExtraItems = quickDockCount > 0 || temporaryDockCount > 0;
  // info 首个分隔符显示条件
  const showFirstSeparator = hasExtraItems || kkOrbEnabled;
  // info 流体球是否参与Dock文档流
  const showInlineOrb = kkOrbEnabled && !kkOrbFixedPositionEnabled;

  return (
    <MeasureContent $dockPosition={dockPosition}>
      {Array.from({ length: yuanDockCount }).map((_, index) => (
        <MeasureBlock key={`yuan-${index}`} $size={tileSize} />
      ))}

      {showFirstSeparator && <DockSeparator dockPosition={dockPosition} />}

      {Array.from({ length: quickDockCount + temporaryDockCount }).map(
        (_, index) => (
          <MeasureBlock key={`extra-${index}`} $size={tileSize} />
        ),
      )}

      {showInlineOrb && <DockSeparator dockPosition={dockPosition} />}
      {showInlineOrb && <MeasureBlock $size={orbSize} />}
    </MeasureContent>
  );
};

// info 测量内容区域
const MeasureContent = styled.div<{ $dockPosition: DockPosition }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: ${DOCK_CONTENT_PADDING}px;
  gap: ${DOCK_ITEM_GAP}px;
  flex-shrink: 0;

  ${(p) =>
    !isHorizontalDockPosition(p.$dockPosition)
      ? `
    flex-direction: column;
  `
      : ''}
`;

// info 测量占位块
const MeasureBlock = styled.div<{ $size: number }>`
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  flex-shrink: 0;
`;
