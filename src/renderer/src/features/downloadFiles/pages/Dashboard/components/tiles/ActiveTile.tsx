import { t } from '../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import type { DownloadTaskView } from '../../../Downloads/types';
import { DashboardTile, TileCaption, TileMetric } from '../DashboardTile';
import {
  getTileContentLevel,
  isNarrowTile,
  type DashboardTileSpan,
} from '../../constants';
import { SectionLabel } from './TilePrimitives';

/** 双列指标 */
const TwoCols = styled.div<{ $columns?: number; $summary?: boolean }>`
  display: grid;
  grid-template-columns: repeat(
    ${(props) => props.$columns ?? 2},
    minmax(0, 1fr)
  );
  gap: 10px;
  min-width: 0;
  flex-shrink: 0;
  margin-top: ${(props) => (props.$summary ? '4px' : '8px')};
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
  line-height: 1;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 紧凑分组 */
const CompactRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
  margin-top: auto;
  padding-top: 8px;
`;

/** 紧凑指标 */
const CompactItem = styled.div`
  display: flex;
  align-items: baseline;
  gap: 3px;
  min-width: 0;
`;

/** 紧凑数值 */
const CompactValue = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
`;

/** 活跃磁贴属性 */
export interface ActiveTileProps {
  /** 任务列表 */
  tasks: DownloadTaskView[];
  /** 活跃任务数 */
  activeCount: number;
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * 活跃任务磁贴
 * @param props 活跃属性
 * @returns 活跃磁贴
 */
export const ActiveTile: React.FC<ActiveTileProps> = ({
  tasks,
  activeCount,
  span,
}: ActiveTileProps) => {
  const downloading = tasks.filter((task) => task.status === 'active').length;
  const waiting = tasks.filter(
    (task) => task.status === 'waiting' || task.status === 'paused',
  ).length;
  const seeding = tasks.filter((task) => task.isSeeding).length;
  const failed = tasks.filter((task) => task.status === 'error').length;
  const resolvedSpan = span ?? { w: 1, h: 1 };
  const level = getTileContentLevel(resolvedSpan);
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const summary = !compact && !detailed;
  const narrow = isNarrowTile(resolvedSpan);
  const total = activeCount || downloading;

  return (
    <DashboardTile label={t("Active tasks")} compact={compact}>
      <TileMetric
        $compact={compact}
        $summary={summary}
        title={t("Active tasks {0}", { "0": total })}
      >
        {total}
      </TileMetric>
      {compact ? (
        <CompactRow>
          <CompactItem title={t("Downloading {0}", { "0": downloading })}>
            <SectionLabel>{t('DL')}</SectionLabel>
            <CompactValue>{downloading}</CompactValue>
          </CompactItem>
          <CompactItem title={t("Waiting {0}", { "0": waiting })}>
            <SectionLabel>{t('Wait (compact)')}</SectionLabel>
            <CompactValue>{waiting}</CompactValue>
          </CompactItem>
          <CompactItem title={t("Seeding {0}", { "0": seeding })}>
            <SectionLabel>{t('Seed (compact)')}</SectionLabel>
            <CompactValue>{seeding}</CompactValue>
          </CompactItem>
        </CompactRow>
      ) : (
        <>
          <TwoCols $columns={narrow ? 1 : 2} $summary={summary}>
            <MetricBlock>
              <TileCaption>{t("Downloading")}</TileCaption>
              <BigValue>{downloading}</BigValue>
            </MetricBlock>
            <MetricBlock>
              <TileCaption>{t("Waiting")}</TileCaption>
              <BigValue>{waiting}</BigValue>
            </MetricBlock>
            {detailed ? (
              <>
                <MetricBlock>
                  <TileCaption>{t("Seeding")}</TileCaption>
                  <BigValue>{seeding}</BigValue>
                </MetricBlock>
                <MetricBlock>
                  <TileCaption>{t("Failed")}</TileCaption>
                  <BigValue>{failed}</BigValue>
                </MetricBlock>
              </>
            ) : null}
          </TwoCols>
          {!detailed ? (
            <TileCaption
              $compact={summary}
              title={t("Seeding {0} · Failed {1}", { "0": seeding, "1": failed })}
            >
              {t("Seeding")} {seeding} {t(" · Failed")} {failed}
            </TileCaption>
          ) : null}
        </>
      )}
    </DashboardTile>
  );
};
