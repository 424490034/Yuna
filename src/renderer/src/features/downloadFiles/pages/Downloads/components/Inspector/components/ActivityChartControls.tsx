import React from 'react';
import styled from 'styled-components';
import { t } from '../../../../../i18n';
import { DownloaderTheme } from '../../../../../styles/tokens';
import { DownloaderButton } from '../../../../../components/ui/Button';

/** 缩放工具栏 */
const Controls = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

/** 缩放比例标签 */
const ZoomLabel = styled.span`
  min-width: 42px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 活动图表缩放控件属性 */
export interface ActivityChartControlsProps {
  /** 当前缩放倍率 */
  zoom: number;
  /** 是否可放大 */
  canZoomIn: boolean;
  /** 是否可缩小 */
  canZoomOut: boolean;
  /** 是否可重置 */
  canReset: boolean;
  /** 放大回调 */
  onZoomIn: () => void;
  /** 缩小回调 */
  onZoomOut: () => void;
  /** 重置回调 */
  onReset: () => void;
}

/**
 * 活动图表缩放控件
 * 提供放大、缩小与重置按钮，并展示当前缩放比例
 * @param props 控件属性
 * @returns 控件元素
 */
export const ActivityChartControls: React.FC<ActivityChartControlsProps> = ({
  zoom,
  canZoomIn,
  canZoomOut,
  canReset,
  onZoomIn,
  onZoomOut,
  onReset,
}: ActivityChartControlsProps) => {
  // 当前缩放百分比
  const zoomPercent = Math.round(zoom * 100);

  return (
    <Controls role="group" aria-label={t('Activity chart zoom')}>
      <DownloaderButton
        size="icon-sm"
        variant="ghost"
        aria-label={t('Zoom out')}
        title={t('Zoom out')}
        disabled={!canZoomOut}
        onClick={onZoomOut}
      >
        <span aria-hidden="true">−</span>
      </DownloaderButton>
      <ZoomLabel
        title={`${t('Zoom')} ${zoomPercent}%`}
        aria-live="polite"
      >
        {zoomPercent}%
      </ZoomLabel>
      <DownloaderButton
        size="icon-sm"
        variant="ghost"
        aria-label={t('Zoom in')}
        title={t('Zoom in')}
        disabled={!canZoomIn}
        onClick={onZoomIn}
      >
        <span aria-hidden="true">+</span>
      </DownloaderButton>
      <DownloaderButton
        size="xs"
        variant="ghost"
        aria-label={t('Reset zoom')}
        title={t('Reset zoom')}
        disabled={!canReset}
        onClick={onReset}
      >
        {t('Reset zoom')}
      </DownloaderButton>
    </Controls>
  );
};
