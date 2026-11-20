import { t } from '../../../../../i18n';
import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import type { Aria2TaskSpeedSample } from '../../../../../../../../../main/utils/aria2/types/monitor';
import { DownloaderTheme } from '../../../../../styles/tokens';
import { formatSpeed, formatTaskTime } from '../../../utils';
import { DownloaderButton } from '../../../../../components/ui/Button';
import {
  ACTIVITY_RANGE_OPTIONS,
  buildActivityChart,
  sliceActivitySamples,
  type ActivityRangeKey,
} from '../utils/activity';
import { useActivityChartViewport } from '../hooks/useActivityChartViewport';
import { ActivityChartControls } from './ActivityChartControls';
import { ActivityChartCanvas } from './ActivityChartCanvas';

/** 摘要 */
const Summary = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 范围工具栏 */
const RangeBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
`;

/** 范围按钮组 */
const RangeGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 范围按钮 */
const RangeButton = styled.button<{ $active: boolean }>`
  height: 28px;
  padding: 0 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-foreground);
  border: 1px solid
    ${(props) =>
      props.$active ? 'var(--dl-focus-ring)' : 'var(--dl-border)'};
  background: ${(props) =>
    props.$active ? 'var(--dl-accent)' : 'transparent'};

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 工具栏右侧操作 */
const RangeActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

/** 活动图表属性 */
export interface ActivityChartProps {
  /** 任务速度采样 */
  samples: Aria2TaskSpeedSample[];
}

/**
 * 活动速度图表
 * 支持范围切换、滚轮缩放、拖拽平移、重置与峰值/当前值展示
 * @param props 图表属性
 * @returns 图表元素
 */
export const ActivityChart: React.FC<ActivityChartProps> = ({
  samples,
}: ActivityChartProps) => {
  const [range, setRange] = useState<ActivityRangeKey>('all');

  // 当前范围采样
  const visibleSamples = useMemo(
    () => sliceActivitySamples(samples, range),
    [range, samples],
  );

  // 当前范围图表模型
  const chart = useMemo(
    () => buildActivityChart(visibleSamples),
    [visibleSamples],
  );

  // 视口控制器
  const viewport = useActivityChartViewport({ enabled: chart !== null });

  // 最新采样
  const latest = visibleSamples[visibleSamples.length - 1];

  return (
    <>
      <RangeBar>
        <RangeGroup role="group" aria-label={t("Activity chart range")}>
          {ACTIVITY_RANGE_OPTIONS.map((option) => (
            <RangeButton
              key={option.key}
              type="button"
              $active={range === option.key}
              aria-pressed={range === option.key}
              onClick={() => setRange(option.key)}
            >
              {t(option.labelKey)}
            </RangeButton>
          ))}
        </RangeGroup>
        <RangeActions>
          <DownloaderButton
            size="xs"
            variant="ghost"
            disabled={range === 'recent' || samples.length === 0}
            onClick={() => setRange('recent')}
          >
            {t("Locate latest sample")}
          </DownloaderButton>
          <ActivityChartControls
            zoom={viewport.viewport.zoom}
            canZoomIn={viewport.canZoomIn}
            canZoomOut={viewport.canZoomOut}
            canReset={viewport.canReset}
            onZoomIn={viewport.zoomIn}
            onZoomOut={viewport.zoomOut}
            onReset={viewport.reset}
          />
        </RangeActions>
      </RangeBar>
      <Summary>
        <span>
          {t("Task speed samples")} {visibleSamples.length}/{samples.length}
        </span>
        <span>
          {t("Current")} ↓ {formatSpeed(chart?.currentDownloadSpeed ?? 0)} · ↑{' '}
          {formatSpeed(chart?.currentUploadSpeed ?? 0)}
        </span>
      </Summary>
      <ActivityChartCanvas chart={chart} viewport={viewport} />
      <Summary>
        <span>
          {t("Peak download")} {formatSpeed(chart?.peakDownloadSpeed ?? 0)} ·{' '}
          {t("Peak upload")} {formatSpeed(chart?.peakUploadSpeed ?? 0)}
        </span>
        <span>
          {latest
            ? `${t("Latest sample")} ${formatTaskTime(latest.createTime)}`
            : '—'}
        </span>
      </Summary>
      <Summary>
        <span>{t("Solid download · dashed upload")}</span>
        <span>{t("Zoom hint")}</span>
      </Summary>
    </>
  );
};
