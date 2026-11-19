import React from 'react';
import styled from 'styled-components';
import { t } from '../../../../../i18n';
import { DownloaderTheme } from '../../../../../styles/tokens';
import type { ActivityChartModel } from '../utils/activity';
import {
  ACTIVITY_MIN_ZOOM,
  activityViewportTransform,
} from '../utils/activityViewport';
import type { ActivityChartViewportController } from '../types/activityChartViewport';

/** 图表容器 */
const Chart = styled.div<{ $pannable: boolean; $dragging: boolean }>`
  position: relative;
  height: 160px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  overflow: hidden;
  background: color-mix(in srgb, var(--dl-muted) 30%, transparent);
  cursor: ${(props) =>
    props.$dragging ? 'grabbing' : props.$pannable ? 'grab' : 'default'};
  touch-action: none;
  user-select: none;

  &:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 图表画布 */
const Svg = styled.svg`
  width: 100%;
  height: 100%;
`;

/** 空态 */
const Empty = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: ${DownloaderTheme.fontSize.body};
  color: var(--dl-muted-foreground);
`;

/** 活动图表画布属性 */
export interface ActivityChartCanvasProps {
  /** 图表模型 */
  chart: ActivityChartModel | null;
  /** 视口控制器 */
  viewport: ActivityChartViewportController;
}

/**
 * 活动图表画布
 * 承载缩放平移交互、曲线与峰值/最新点标记
 * @param props 画布属性
 * @returns 画布元素
 */
export const ActivityChartCanvas: React.FC<ActivityChartCanvasProps> = ({
  chart,
  viewport,
}: ActivityChartCanvasProps) => {
  // 图表内容变换
  const contentTransform = activityViewportTransform(viewport.viewport);

  return (
    <Chart
      ref={viewport.chartRef}
      role="group"
      tabIndex={0}
      aria-label={t('Activity chart viewport')}
      $pannable={viewport.viewport.zoom > ACTIVITY_MIN_ZOOM}
      $dragging={viewport.isDragging}
      onPointerDown={viewport.onPointerDown}
      onPointerMove={viewport.onPointerMove}
      onPointerUp={viewport.onPointerUp}
      onPointerCancel={viewport.onPointerCancel}
      onDoubleClick={viewport.onDoubleClick}
      onKeyDown={viewport.onKeyDown}
    >
      {chart ? (
        <Svg viewBox="0 0 1000 300" preserveAspectRatio="none">
          <g data-testid="activity-chart-viewport" transform={contentTransform}>
            <polyline
              points={chart.downPoints}
              fill="none"
              stroke="hsl(var(--dl-chart-1))"
              strokeWidth={4}
              vectorEffect="non-scaling-stroke"
            />
            <polyline
              points={chart.upPoints}
              fill="none"
              stroke="hsl(var(--dl-chart-2))"
              strokeWidth={4}
              strokeDasharray="10 6"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={chart.peakPoint.x}
              cy={chart.peakPoint.y}
              r={4}
              fill="hsl(var(--dl-chart-2))"
            />
            <circle
              cx={chart.latestPoint.x}
              cy={chart.latestPoint.y}
              r={5}
              fill="hsl(var(--dl-chart-1))"
            />
          </g>
        </Svg>
      ) : (
        <Empty>{t('No activity samples')}</Empty>
      )}
    </Chart>
  );
};
