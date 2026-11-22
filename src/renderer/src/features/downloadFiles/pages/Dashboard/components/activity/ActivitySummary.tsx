import { t } from '../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import { TileCaption } from '../DashboardTile';
import { formatCoverageDate } from '../../utils/activityCalendar';
import type { DashboardLoadState } from '../../hooks/useDashboardData';

/** 图例 */
const Legend = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: ${DownloaderTheme.fontSize.micro};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 图例单元 */
const LegendCell = styled.span<{ $depth: number }>`
  width: 9px;
  height: 9px;
  border-radius: 2px;
  background: ${(props) => {
    if (props.$depth <= 0) {
      return 'var(--dl-muted)';
    }
    const alpha = [0.25, 0.45, 0.7, 1][Math.min(3, props.$depth - 1)];
    return `hsl(var(--dl-chart-1) / ${alpha})`;
  }};
`;

/** 选中日期说明 */
const SelectedLine = styled(TileCaption)`
  margin-top: 8px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
`;

/** 状态提示 */
const Notice = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: ${DownloaderTheme.fontSize.micro};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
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

/** 活动总计 */
export interface ActivityTotals {
  /** 提交数量 */
  submitted: number;
  /** 完成数量 */
  downloadCompleted: number;
  /** 补录完成数量 */
  recovered: number;
}

/** 活动摘要属性 */
export interface ActivitySummaryProps {
  /** 是否紧凑 */
  compact: boolean;
  /** 今日统计 */
  today: { submitted: number; downloadCompleted: number };
  /** 选中日期说明 */
  selectedTitle: string;
  /** 活动总计 */
  totals: ActivityTotals;
  /** 覆盖率起始日期 */
  coverageStart: string;
  /** 覆盖率天数 */
  coverageDays: number;
  /** 有活动天数 */
  activeDays: number;
  /** 覆盖缺口时间 */
  coverageGapAt: number | null;
  /** 数据状态 */
  state: DashboardLoadState;
  /** 重试 */
  onRetry: () => void;
}

/**
 * 活动摘要
 * 展示今日、图例、选中日期与覆盖率信息
 * @param props 摘要属性
 * @returns 活动摘要
 */
export const ActivitySummary: React.FC<ActivitySummaryProps> = ({
  compact,
  today,
  selectedTitle,
  totals,
  coverageStart,
  coverageDays,
  activeDays,
  coverageGapAt,
  state,
  onRetry,
}: ActivitySummaryProps) => (
  <>
    <Legend role="img" aria-label={t('Task activity intensity legend')}>
      <TileCaption $compact={compact}>
        {t('Today: submitted {0} · completed {1}', {
          '0': today.submitted,
          '1': today.downloadCompleted,
        })}
      </TileCaption>
      <span>{t('Less')}</span>
      <LegendCell $depth={0} />
      <LegendCell $depth={1} />
      <LegendCell $depth={2} />
      <LegendCell $depth={3} />
      <LegendCell $depth={4} />
      <span>{t('More')}</span>
    </Legend>
    <SelectedLine data-testid="activity-selected-day" role="status">
      {selectedTitle}
    </SelectedLine>
    <Notice>
      {totals.submitted + totals.downloadCompleted === 0 ? (
        <span>{t('No activity data')}</span>
      ) : (
        <span>
          {t('Total: submitted {0} · completed {1}', {
            '0': totals.submitted,
            '1': totals.downloadCompleted,
          })}
          {totals.recovered > 0
            ? t('  · Recovered {0}', { '0': totals.recovered })
            : ''}
        </span>
      )}
      <span>
        {t('Coverage since {0} · {1} days · {2} active days', {
          '0': coverageStart,
          '1': coverageDays,
          '2': activeDays,
        })}
      </span>
      {coverageGapAt !== null ? (
        <span>
          {t('Coverage gap {0}', { '0': formatCoverageDate(coverageGapAt) })}
        </span>
      ) : null}
      {state === 'stale' ? (
        <>
          <span>{t('Data may be out of date')}</span>
          <RetryButton type="button" onClick={onRetry}>
            {t('Retry')}
          </RetryButton>
        </>
      ) : null}
    </Notice>
  </>
);
