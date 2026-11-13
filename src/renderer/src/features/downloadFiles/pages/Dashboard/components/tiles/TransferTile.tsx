import { t } from '../../../../i18n';
import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import type { TransferTileData } from '../../hooks/useDashboardData';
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

/** 状态区块 */
const StateBlock = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 48px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  text-align: center;
`;

/** 重试按钮 */
const RetryButton = styled.button`
  border: 1px solid var(--dl-border);
  border-radius: 999px;
  padding: 1px 10px;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  &:hover {
    border-color: var(--dl-ring);
  }
`;

/** 状态提示 */
const Notice = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
`;

/** 传输磁贴属性 */
export interface TransferTileProps {
  /** 传输统计状态 */
  transfer: TransferTileData;
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/** 解析十进制字节字符串 */
const parseByteString = (value: string | undefined): number => {
  if (!value) {
    return 0;
  }
  try {
    const bytes = BigInt(value);
    return bytes > 0n ? Number(bytes) : 0;
  } catch {
    return 0;
  }
};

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
  const snapshot = transfer.snapshot;
  const current = range === 'today' ? snapshot?.today : snapshot?.allTime;
  const down = parseByteString(current?.downloadBytes);
  const up = parseByteString(current?.uploadBytes);
  const total = down + up;
  const upPercent = total > 0 ? (up / total) * 100 : 0;
  const totalText = formatBytes(total, 2);
  const todayDown = formatBytes(parseByteString(snapshot?.today?.downloadBytes));
  const allDown = formatBytes(parseByteString(snapshot?.allTime?.downloadBytes));

  const coverageHint = useMemo(() => {
    if (!snapshot) {
      return '';
    }
    const coverageStartedAt = snapshot.coverage.coverageStartedAt;
    if (coverageStartedAt > snapshot.range.startMs) {
      const time = new Date(coverageStartedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      return t("Statistics since {0}", { "0": time });
    }
    if (snapshot.coverage.coverageGapAt !== null) {
      return t("Statistics coverage gap exists");
    }
    return '';
  }, [snapshot]);

  const renderContent = () => {
    if (transfer.state === 'loading') {
      return (
        <StateBlock role="status" aria-live="polite">
          {t("Loading transfer statistics...")}
        </StateBlock>
      );
    }
    if (transfer.state === 'unavailable') {
      return (
        <StateBlock role="alert">
          {t("Transfer statistics unavailable")}
          <RetryButton type="button" onClick={transfer.retry}>
            {t("Retry")}
          </RetryButton>
        </StateBlock>
      );
    }

    return (
      <>
        <TileMetric $compact={compact} title={totalText}>
          {totalText}
        </TileMetric>
        <RangeRow>
          <RangeButton
            type="button"
            $active={range === 'today'}
            onClick={() => setRange('today')}
          >
            {t("Today")}
          </RangeButton>
          <RangeButton
            type="button"
            $active={range === 'allTime'}
            onClick={() => setRange('allTime')}
          >
            {t("All")}
          </RangeButton>
        </RangeRow>
        {compact ? (
          <TileCaption title={t("Today {0} · Total {1}", { "0": todayDown, "1": allDown })}>
            {t("Today")} {todayDown} {t(" · Total")} {allDown}
          </TileCaption>
        ) : (
          <>
            <RatioBar aria-hidden="true">
              <RatioSegment $width={100 - upPercent} />
              <RatioSegment $width={upPercent} $up />
            </RatioBar>
            <TwoCols $single={narrow}>
              <MetricBlock>
                <TileCaption>{t("Download")}</TileCaption>
                <BigValue title={formatBytes(down)}>{formatBytes(down)}</BigValue>
              </MetricBlock>
              <MetricBlock>
                <TileCaption>{t("Upload")}</TileCaption>
                <BigValue title={formatBytes(up)}>{formatBytes(up)}</BigValue>
              </MetricBlock>
            </TwoCols>
            {detailed ? (
              <TileCaption title={t("Today {0} · Total {1}", { "0": todayDown, "1": allDown })}>
                {t("Today")} {todayDown} {t(" · Total")} {allDown}
              </TileCaption>
            ) : null}
          </>
        )}
        {coverageHint || transfer.state === 'stale' ? (
          <Notice>
            {coverageHint ? <span>{coverageHint}</span> : null}
            {transfer.state === 'stale' ? (
              <>
                <span>{t("Data may be out of date")}</span>
                <RetryButton type="button" onClick={transfer.retry}>
                  {t("Retry")}
                </RetryButton>
              </>
            ) : null}
          </Notice>
        ) : null}
      </>
    );
  };

  return (
    <DashboardTile
      label={range === 'today' ? t("Today's transfer") : t("Total transfer")}
      compact={compact}
    >
      {renderContent()}
    </DashboardTile>
  );
};
