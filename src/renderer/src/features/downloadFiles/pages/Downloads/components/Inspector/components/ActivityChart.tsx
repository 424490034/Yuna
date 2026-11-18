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

/** 图表容器 */
const Chart = styled.div`
  position: relative;
  height: 160px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  overflow: hidden;
  background: color-mix(in srgb, var(--dl-muted) 30%, transparent);
`;

/** 图表画布 */
const Svg = styled.svg`
  width: 100%;
  height: 100%;
`;

/** 摘要 */
const Summary = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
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

/** 范围工具栏 */
const RangeBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

/** 范围按钮组 */
const RangeGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

/** 范围按钮 */
const RangeButton = styled.button<{ $active: boolean }>`
  height: 24px;
  padding: 0 8px;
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

/** 活动图表属性 */
export interface ActivityChartProps {
  /** 任务速度采样 */
  samples: Aria2TaskSpeedSample[];
}

/**
 * 活动速度图表
 * 支持范围切换、峰值与当前值展示、最新采样点定位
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
        <DownloaderButton
          size="xs"
          variant="ghost"
          disabled={range === 'recent' || samples.length === 0}
          onClick={() => setRange('recent')}
        >
          {t("Locate latest sample")}
        </DownloaderButton>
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
      <Chart>
        {chart ? (
          <Svg viewBox="0 0 1000 300" preserveAspectRatio="none">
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
          </Svg>
        ) : (
          <Empty>{t("No activity samples")}</Empty>
        )}
      </Chart>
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
      </Summary>
    </>
  );
};
