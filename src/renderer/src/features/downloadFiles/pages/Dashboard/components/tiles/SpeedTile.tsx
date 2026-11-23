import { t } from '../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import { formatBytes, formatSpeed } from '../../../Downloads/utils';
import { DashboardTile, TileMetric, TileUnit } from '../DashboardTile';
import { SpeedSparkline } from '../SpeedSparkline';
import { getTileContentLevel, type DashboardTileSpan } from '../../constants';

/** 相对容器 */
const Relative = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
`;

/** 峰值文本 */
const Peak = styled.span`
  position: absolute;
  right: 0;
  bottom: 4px;
  max-width: 100%;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 速度磁贴属性 */
export interface SpeedTileProps {
  /** 方向 */
  kind: 'down' | 'up';
  /** 当前速度 */
  speed: number;
  /** 历史序列 */
  values: number[];
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * 速度磁贴
 * @param props 速度属性
 * @returns 速度磁贴
 */
export const SpeedTile: React.FC<SpeedTileProps> = ({
  kind,
  speed,
  values,
  span,
}: SpeedTileProps) => {
  const peak = Math.max(0, ...values);
  const isDown = kind === 'down';
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';
  const showPeak = level !== 'compact';
  const speedText = `${formatBytes(speed, 1)}/s`;

  return (
    <DashboardTile
      label={isDown ? t("Download speed") : t("Upload speed")}
      compact={compact}
    >
      <Relative>
        <SpeedSparkline
          values={values}
          color={`hsl(var(--dl-chart-${isDown ? 1 : 2}))`}
          fill={`var(--dl-${isDown ? 'download' : 'upload'}-fill)`}
        />
        <TileMetric
          $compact={compact}
          title={speedText}
          className={speed > 0 ? 'dl-speed-value' : undefined}
        >
          {formatBytes(speed, 1)}
          <TileUnit $compact={compact}>/s</TileUnit>
        </TileMetric>
        {showPeak ? (
          <Peak title={t("Peak {0}", { "0": formatSpeed(peak) })}>
            {t("Peak")} {formatSpeed(peak)}
          </Peak>
        ) : null}
      </Relative>
    </DashboardTile>
  );
};
