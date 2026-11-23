import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import type { DownloadTaskView } from '../../Downloads/types';
import type { ActivityTileData } from '../hooks/useDashboardData';
import { useActivityDayView } from '../hooks/useActivityDayView';
import { useDashboardTaskActions } from '../hooks/useDashboardTaskActions';
import { formatBytes } from '../../Downloads/utils';
import { DashboardTile, TileCaption } from './DashboardTile';
import { LinkButton } from './tiles/TilePrimitives';
import { ActivityCalendar } from './activity/ActivityCalendar';
import { ActivitySummary } from './activity/ActivitySummary';
import { ActivityTileState } from './activity/ActivityTileState';
import { DayTaskSection } from './activity/DayTaskSection';
import { LiveActivitySection } from './activity/LiveActivitySection';
import {
  buildActivityCalendar,
  buildMonthLabels,
  CALENDAR_DAYS,
  formatCoverageDate,
} from '../utils/activityCalendar';
import {
  getTileContentLevel,
  type DashboardTileSpan,
} from '../constants';
import {
  selectLiveTasks,
  type DashboardTaskAction,
} from '../utils/taskOrder';

/** 活动磁贴属性 */
export interface ActivityTileProps {
  /** 活动数据状态 */
  activity: ActivityTileData;
  /** 全部任务 */
  tasks?: DownloadTaskView[];
  /** 磁贴占位 */
  span?: DashboardTileSpan;
  /** 受控选中日期 */
  selectedDateKey?: string;
  /** 选中日期回调 */
  onSelectDate?: (dateKey: string) => void;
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
  selectedDateKey,
  onSelectDate,
}: ActivityTileProps) => {
  const { pendingIds, runAction, openTask, openDownloads } =
    useDashboardTaskActions();
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const snapshot = activity.snapshot;
  // 活动事件
  const events = useMemo(() => snapshot?.events ?? [], [snapshot?.events]);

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
  // 当天视图
  const {
    selectedDateKey: activeDateKey,
    selectedCell: selected,
    dayTasks,
    dayStats,
    selectedTaskId,
    daySectionOpen,
    selectDate,
    selectTask,
    closeDaySection,
  } = useActivityDayView({
    calendar,
    tasks: tasks ?? [],
    events,
    selectedDateKey,
    onSelectDate,
  });
  // 实时活动任务
  const liveTasks = useMemo(() => selectLiveTasks(tasks ?? []), [tasks]);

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
    if (activity.state === 'loading' || activity.state === 'unavailable') {
      return (
        <ActivityTileState state={activity.state} onRetry={activity.retry} />
      );
    }

    return (
      <>
        {!compact && daySectionOpen ? (
          <DayTaskSection
            dateKey={activeDateKey}
            stats={dayStats}
            tasks={dayTasks}
            pendingIds={pendingIds}
            selectedTaskId={selectedTaskId}
            compact={compact}
            onSelectTask={selectTask}
            onOpenTask={openTask}
            onAction={handleAction}
            onShowLive={closeDaySection}
          />
        ) : !compact ? (
          <LiveActivitySection
            tasks={liveTasks}
            pendingIds={pendingIds}
            limit={liveLimit}
            onOpen={openTask}
            onAction={handleAction}
          />
        ) : (
          <TileCaption data-testid="activity-live-count">
            {daySectionOpen
              ? t(
                  'Day stats: submitted {0} · completed {1} · failed {2} · transferred {3}',
                  {
                    '0': dayStats.submitted,
                    '1': dayStats.completed,
                    '2': dayStats.failed,
                    '3': formatBytes(dayStats.transferredBytes),
                  },
                )
              : `${t('Live activity')} ${liveTasks.length}`}
          </TileCaption>
        )}
        <ActivityCalendar
          calendar={calendar}
          monthLabels={monthLabels}
          selectedKey={activeDateKey}
          onSelect={selectDate}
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
      scrollable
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
