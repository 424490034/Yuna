import React, { useMemo } from 'react';
import RGL, { WidthProvider, type Layout } from 'react-grid-layout';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import {
  TILE_LABELS,
  type DashboardLayoutItem,
  type DashboardTileId,
} from '../constants';
import { TileErrorBoundary } from './TileErrorBoundary';

const ReactGridLayout = WidthProvider(RGL);

/** 网格间距 */
const GRID_GAP = 16;

/** 单行最小高度（保证磁贴内容不互相覆盖） */
const MIN_ROW_HEIGHT = 112;

/** 网格容器 */
const Wrapper = styled.div`
  flex: 1;
  min-height: 0;
  padding-bottom: 12px;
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
 * 行高按容器高度自适应，使网格填满当前页面
 * @param props 网格属性
 * @returns 网格元素
 */
export const DashboardGrid: React.FC<DashboardGridProps> = ({
  items,
  layout,
  onLayoutChange,
}: DashboardGridProps) => {
  // 容器尺寸（宽度由 WidthProvider 提供，高度用于计算行高）
  const { height, ref } = useResizeDetector();

  // 当前布局占用的总行数
  const rows = useMemo(
    () =>
      layout.reduce((max, item) => Math.max(max, item.y + item.h), 1),
    [layout],
  );

  // 自适应行高：按可用高度均分给全部行，最低保证磁贴内容不重叠
  const rowHeight = useMemo(() => {
    if (!height) {
      return MIN_ROW_HEIGHT;
    }
    const available = height - GRID_GAP * (rows - 1);
    return Math.max(MIN_ROW_HEIGHT, Math.floor(available / rows));
  }, [height, rows]);

  return (
    <Wrapper ref={ref}>
      <ReactGridLayout
        className="dl-dashboard-grid"
        layout={layout}
        cols={4}
        rowHeight={rowHeight}
        margin={[GRID_GAP, GRID_GAP]}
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
