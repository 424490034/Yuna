import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import type { DownloadTaskView } from '../../Downloads/types';
import type { ActivityTileData } from '../hooks/useDashboardData';
import { useDashboardTaskActions } from '../hooks/useDashboardTaskActions';
import { DownloaderTheme } from '../../../styles/tokens';
import { DashboardTile, TileCaption } from './DashboardTile';
import { LinkButton } from './tiles/TilePrimitives';
import { ActivityCalendar } from './activity/ActivityCalendar';
import { ActivitySummary } from './activity/ActivitySummary';
import { LiveActivitySection } from './activity/LiveActivitySection';
import {
  buildActivityCalendar,
  buildMonthLabels,
  CALENDAR_DAYS,
  formatCoverageDate,
  getTodayKey,
} from '../utils/activityCalendar';
import {
  getTileContentLevel,
  type DashboardTileSpan,
} from '../constants';
import type { DashboardTaskAction } from '../utils/taskOrder';

/** 状态区块 */
const StateBlock = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 56px;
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

/** 活动磁贴属性 */
export interface ActivityTileProps {
  /** 活动数据状态 */
  activity: ActivityTileData;
  /** 实时活动任务 */
  tasks?: DownloadTaskView[];
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * 活动磁贴
 * 展示实时活动、活动日历与覆盖率
 * @param props 活动属性
 * @returns 活动磁贴
 */
export const ActivityTile: React.FC<ActivityTileProps> = ({
  activity,
  tasks,
  span,
}: ActivityTileProps) => {
  const { pendingIds, runAction, openTask, openDownloads } =
    useDashboardTaskActions();
  const [selectedKey, setSelectedKey] = useState<string>(() => getTodayKey());
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const snapshot = activity.snapshot;

  // 活动日历
  const calendar = useMemo(
    () => buildActivityCalendar(snapshot),
    [snapshot],
  );
  // 月份标签
  const monthLabels = useMemo(
    () => buildMonthLabels(calendar),
    [calendar],
  );

  // 有活动的天数
  const activeDays = useMemo(
    () => calendar.filter((day) => day.depth > 0).length,
    [calendar],
  );
  // 覆盖率天数
  const coverageDays = snapshot
    ? Math.max(
        1,
        Math.min(
          CALENDAR_DAYS,
          Math.ceil(
            (Date.now() - snapshot.coverage.trackingStartedAt) /
              (24 * 60 * 60 * 1000),
          ),
        ),
      )
    : 0;
  // 活动总次数
  const totals = useMemo(() => {
    const days = snapshot?.days ?? [];
    return days.reduce(
      (acc, day) => ({
        submitted: acc.submitted + day.submitted,
        downloadCompleted: acc.downloadCompleted + day.downloadCompleted,
        recovered: acc.recovered + day.recoveredDownloadCompleted,
      }),
      { submitted: 0, downloadCompleted: 0, recovered: 0 },
    );
  }, [snapshot]);
  // 今日统计
  const today = useMemo(() => {
    const todayKey = calendar[calendar.length - 1]?.dateKey ?? '';
    const day = snapshot?.days.find((item) => item.dateKey === todayKey);
    return {
      submitted: day?.submitted ?? 0,
      downloadCompleted: day?.downloadCompleted ?? 0,
    };
  }, [calendar, snapshot]);
  // 选中日期
  const selected =
    calendar.find((day) => day.dateKey === selectedKey) ??
    calendar[calendar.length - 1];
  // 实时活动任务
  const liveTasks = useMemo(() => tasks ?? [], [tasks]);

  /**
   * 执行任务操作
   * @param action 操作
   * @param taskId 任务标识
   */
  const handleAction = useCallback(
    (action: DashboardTaskAction, taskId: string) => {
      void runAction(action, taskId);
    },
    [runAction],
  );

  const coverageStart = formatCoverageDate(
    snapshot?.coverage.trackingStartedAt ?? 0,
  );
  const coverageGapAt = snapshot?.coverage.coverageGapAt ?? null;
  const liveLimit = detailed ? 3 : 2;

  const renderContent = () => {
    if (activity.state === 'loading') {
      return (
        <StateBlock role="status" aria-live="polite">
          {t('Loading activity data...')}
        </StateBlock>
      );
    }
    if (activity.state === 'unavailable') {
      return (
        <StateBlock role="alert">
          {t('Activity data unavailable')}
          <RetryButton type="button" onClick={activity.retry}>
            {t('Retry')}
          </RetryButton>
        </StateBlock>
      );
    }

    return (
      <>
        {!compact ? (
          <LiveActivitySection
            tasks={liveTasks}
            pendingIds={pendingIds}
            limit={liveLimit}
            onOpen={openTask}
            onAction={handleAction}
          />
        ) : (
          <TileCaption data-testid="activity-live-count">
            {t('Live activity')} {liveTasks.length}
          </TileCaption>
        )}
        <ActivityCalendar
          calendar={calendar}
          monthLabels={monthLabels}
          selectedKey={selected?.dateKey ?? selectedKey}
          onSelect={setSelectedKey}
        />
        <ActivitySummary
          compact={compact}
          today={today}
          selectedTitle={selected?.title ?? ''}
          totals={totals}
          coverageStart={coverageStart}
          coverageDays={coverageDays}
          activeDays={activeDays}
          coverageGapAt={coverageGapAt}
          state={activity.state}
          onRetry={activity.retry}
        />
      </>
    );
  };

  return (
    <DashboardTile
      label={t('Activity')}
      compact={compact}
      action={
        <LinkButton type="button" onClick={openDownloads}>
          {t('View all')}
        </LinkButton>
      }
    >
      {renderContent()}
    </DashboardTile>
  );
};
