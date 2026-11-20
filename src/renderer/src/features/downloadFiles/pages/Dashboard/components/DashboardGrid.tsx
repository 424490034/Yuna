import React from 'react';
import RGL, { WidthProvider, type Layout } from 'react-grid-layout';
import styled from 'styled-components';
import {
  TILE_LABELS,
  type DashboardLayoutItem,
  type DashboardTileId,
} from '../constants';
import { TileErrorBoundary } from './TileErrorBoundary';

const ReactGridLayout = WidthProvider(RGL);

/** 网格容器 */
const Wrapper = styled.div`
  flex: 1;
  min-height: 0;
  padding-bottom: 24px;
  overflow: auto;
`;

/** 磁贴插槽 */
const Slot = styled.div`
  height: 100%;
  min-width: 0;

  & > * {
    height: 100%;
  }
`;

/** 网格项 */
export interface DashboardGridItem {
  /** 磁贴标识 */
  id: DashboardTileId;
  /** 磁贴内容 */
  node: React.ReactNode;
}

/** 网格属性 */
export interface DashboardGridProps {
  /** 可见磁贴 */
  items: DashboardGridItem[];
  /** 当前布局 */
  layout: DashboardLayoutItem[];
  /** 布局变更 */
  onLayoutChange: (layout: Layout[]) => void;
}

/**
 * 仪表盘拖拽缩放网格
 * @param props 网格属性
 * @returns 网格元素
 */
export const DashboardGrid: React.FC<DashboardGridProps> = ({
  items,
  layout,
  onLayoutChange,
}: DashboardGridProps) => {
  return (
    <Wrapper>
      <ReactGridLayout
        className="dl-dashboard-grid"
        layout={layout}
        cols={4}
        rowHeight={160}
        margin={[20, 20]}
        containerPadding={[0, 0]}
        compactType={null}
        preventCollision={false}
        isDraggable
        isResizable
        draggableCancel="button, input, textarea, a, .dl-no-drag"
        resizeHandles={['se', 's', 'e']}
        onLayoutChange={onLayoutChange}
      >
        {items.map((item) => (
          <div key={item.id}>
            <Slot>
              <TileErrorBoundary tile={TILE_LABELS[item.id]}>
                {item.node}
              </TileErrorBoundary>
            </Slot>
          </div>
        ))}
      </ReactGridLayout>
    </Wrapper>
  );
};
