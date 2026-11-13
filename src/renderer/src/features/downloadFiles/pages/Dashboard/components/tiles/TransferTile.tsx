import React, { useState } from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import type { QueryTransferStatsResponse } from '../../../../../../apis/aria2/downloader';
import { formatBytes } from '../../../Downloads/utils';
import { DashboardTile, TileCaption, TileMetric } from '../DashboardTile';
import {
  getTileContentLevel,
  isNarrowTile,
  type DashboardTileSpan,
} from '../../constants';

/** 传输比例条 */
const RatioBar = styled.div`
  display: flex;
  width: 100%;
  height: 20px;
  gap: 4px;
  margin-top: 8px;
`;

/** 比例段 */
const RatioSegment = styled.div<{ $width: number; $up?: boolean }>`
  width: ${(props) => `${props.$width}%`};
  height: 100%;
  border-radius: 4px;
  background: ${(props) =>
    props.$up ? 'hsl(var(--dl-chart-2))' : 'hsl(var(--dl-chart-1))'};
`;

/** 统计范围切换 */
const RangeRow = styled.div`
  display: flex;
  gap: 6px;
  margin-top: 6px;
`;

/** 范围按钮 */
const RangeButton = styled.button<{ $active: boolean }>`
  border: 1px solid var(--dl-border);
  border-radius: 999px;
  padding: 1px 8px;
  background: ${(props) => (props.$active ? 'var(--dl-accent)' : 'transparent')};
  color: ${(props) =>
    props.$active ? 'var(--dl-foreground)' : 'var(--dl-muted-foreground)'};
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  &:hover {
    border-color: var(--dl-ring);
  }
`;

/** 双列指标 */
const TwoCols = styled.div<{ $single?: boolean }>`
  display: grid;
  grid-template-columns: ${(props) =>
    props.$single ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))'};
  gap: 10px;
  min-width: 0;
  margin-top: 8px;
`;

/** 指标块 */
const MetricBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow: hidden;
`;

/** 数值 */
const BigValue = styled.span`
  font-size: ${DownloaderTheme.fontSize.title};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 传输磁贴属性 */
export interface TransferTileProps {
  /** 传输统计 */
  transfer?: QueryTransferStatsResponse;
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * 传输磁贴
 * @param props 传输属性
 * @returns 传输磁贴
 */
export const TransferTile: React.FC<TransferTileProps> = ({
  transfer,
  span,
}: TransferTileProps) => {
  const [range, setRange] = useState<'today' | 'allTime'>('today');
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const narrow = isNarrowTile(span ?? { w: 1, h: 1 });
  const current = range === 'today' ? transfer?.today : transfer?.allTime;
  const down = Number(current?.downloadBytes ?? 0);
  const up = Number(current?.uploadBytes ?? 0);
  const total = down + up;
  const upPercent = total > 0 ? (up / total) * 100 : 0;
  const totalText = formatBytes(total, 2);
  const todayDown = formatBytes(Number(transfer?.today?.downloadBytes ?? 0));
  const allDown = formatBytes(Number(transfer?.allTime?.downloadBytes ?? 0));

  return (
    <DashboardTile
      label={range === 'today' ? '今日传输' : '累计传输'}
      compact={compact}
    >
      <TileMetric $compact={compact} title={totalText}>
        {totalText}
      </TileMetric>
      <RangeRow>
        <RangeButton
          type="button"
          $active={range === 'today'}
          onClick={() => setRange('today')}
        >
          今日
        </RangeButton>
        <RangeButton
          type="button"
          $active={range === 'allTime'}
          onClick={() => setRange('allTime')}
        >
          全部
        </RangeButton>
      </RangeRow>
      {compact ? (
        <TileCaption title={`今日下载 ${todayDown} · 累计下载 ${allDown}`}>
          今日 {todayDown} · 累计 {allDown}
        </TileCaption>
      ) : (
        <>
          <RatioBar aria-hidden="true">
            <RatioSegment $width={100 - upPercent} />
            <RatioSegment $width={upPercent} $up />
          </RatioBar>
          <TwoCols $single={narrow}>
            <MetricBlock>
              <TileCaption>下载</TileCaption>
              <BigValue title={formatBytes(down)}>{formatBytes(down)}</BigValue>
            </MetricBlock>
            <MetricBlock>
              <TileCaption>上传</TileCaption>
              <BigValue title={formatBytes(up)}>{formatBytes(up)}</BigValue>
            </MetricBlock>
          </TwoCols>
          {detailed ? (
            <TileCaption title={`今日下载 ${todayDown} · 累计下载 ${allDown}`}>
              今日 {todayDown} · 累计 {allDown}
            </TileCaption>
          ) : null}
        </>
      )}
    </DashboardTile>
  );
};
