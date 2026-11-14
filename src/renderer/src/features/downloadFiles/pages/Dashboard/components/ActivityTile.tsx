import { t } from '../../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { Aria2ActivityDay } from '../../../../../../../main/utils/aria2/types/monitor';
import type { ActivityTileData } from '../hooks/useDashboardData';
import { DownloaderTheme } from '../../../styles/tokens';
import { DashboardTile, TileCaption } from './DashboardTile';
import { getTileContentLevel, type DashboardTileSpan } from '../constants';

/** 日历框架 */
const CalendarFrame = styled.div`
  display: flex;
  flex: 1;
  gap: 4px;
  min-height: 0;
  min-width: 0;
  margin-top: 8px;
`;

/** 星期标签列 */
const WeekdayColumn = styled.div`
  display: grid;
  grid-template-rows: repeat(7, minmax(6px, 1fr));
  gap: 2px;
  flex-shrink: 0;
  width: 12px;
  padding-top: 14px;
`;

/** 星期标签 */
const WeekdayLabel = styled.span<{ $row: number }>`
  grid-row: ${(props) => props.$row};
  display: flex;
  align-items: center;
  font-size: 8px;
  line-height: 1;
  color: var(--dl-muted-foreground);
  user-select: none;
`;

/** 日历主体 */
const CalendarArea = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
`;

/** 月份标签行 */
const MonthRow = styled.div`
  display: grid;
  grid-template-columns: repeat(53, minmax(0, 1fr));
  gap: 2px;
  height: 12px;
  margin-bottom: 2px;
  overflow: hidden;
`;

/** 月份标签槽 */
const MonthSlot = styled.span`
  position: relative;
  z-index: 1;
  min-width: 0;
  font-size: 8px;
  line-height: 12px;
  color: var(--dl-muted-foreground);
  white-space: nowrap;
  overflow: visible;
  user-select: none;
`;

/** 日历网格 */
const Calendar = styled.div`
  display: grid;
  grid-auto-flow: column;
  grid-template-columns: repeat(53, minmax(0, 1fr));
  grid-template-rows: repeat(7, minmax(6px, 1fr));
  gap: 2px;
  flex: 1;
  min-height: 0;
  direction: ltr;
  overflow: hidden;
`;

/** 日期单元 */
const Cell = styled.span<{ $depth: number; $untracked?: boolean }>`
  width: 100%;
  min-height: 6px;
  aspect-ratio: 1;
  border-radius: 2px;
  opacity: ${(props) => (props.$untracked ? 0.35 : 1)};
  background: ${(props) => {
    if (props.$depth <= 0) {
      return 'var(--dl-muted)';
    }
    const alpha = [0.25, 0.45, 0.7, 1][Math.min(3, props.$depth - 1)];
    return `hsl(var(--dl-chart-1) / ${alpha})`;
  }};
`;

/** 图例 */
const Legend = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  font-size: ${DownloaderTheme.fontSize.micro};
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

/** 状态提示 */
const Notice = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
`;

/** 活动磁贴属性 */
export interface ActivityTileProps {
  /** 活动数据状态 */
  activity: ActivityTileData;
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/** 日历天数 */
const CALENDAR_DAYS = 371;

/** 活动强度 */
const activityDepth = (completed: number): number => {
  if (completed <= 0) {
    return 0;
  }
  if (completed === 1) {
    return 1;
  }
  if (completed <= 3) {
    return 2;
  }
  if (completed <= 7) {
    return 3;
  }
  return 4;
};

/** 格式化覆盖率日期 */
const formatCoverageDate = (time: number): string => {
  if (!Number.isFinite(time) || time <= 0) {
    return t("Unknown");
  }
  return new Date(time).toLocaleDateString();
};

/**
 * 活动日历磁贴
 * @param props 活动属性
 * @returns 活动磁贴
 */
export const ActivityTile: React.FC<ActivityTileProps> = ({
  activity,
  span,
}: ActivityTileProps) => {
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';
  const snapshot = activity.snapshot;

  // 构建最近 371 天日历
  const calendar = useMemo(() => {
    const map = new Map(
      (snapshot?.days ?? []).map((day: Aria2ActivityDay) => [
        day.dateKey,
        day,
      ]),
    );
    const trackingStartedAt = snapshot?.coverage.trackingStartedAt ?? 0;
    const result: Array<{
      dateKey: string;
      depth: number;
      untracked: boolean;
      title: string;
    }> = [];
    const today = new Date();

    for (let offset = CALENDAR_DAYS - 1; offset >= 0; offset -= 1) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      const year = date.getFullYear();
      const month = `${date.getMonth() + 1}`.padStart(2, '0');
      const day = `${date.getDate()}`.padStart(2, '0');
      const dateKey = `${year}-${month}-${day}`;
      const dayEnd = new Date(year, date.getMonth(), date.getDate() + 1).getTime();
      const entry = map.get(dateKey);
      const completed = entry?.downloadCompleted ?? 0;
      const submitted = entry?.submitted ?? 0;
      const recovered = entry?.recoveredDownloadCompleted ?? 0;
      const untracked = trackingStartedAt >= dayEnd;
      result.push({
        dateKey,
        depth: activityDepth(completed),
        untracked,
        title: t("{0}: submitted {1}, completed {2}, recovered {3}", { "0": dateKey, "1": submitted, "2": completed, "3": recovered }),
      });
    }

    return result;
  }, [snapshot]);

  // 月份标签
  const monthLabels = useMemo(() => {
    const labels = new Map<number, string>();
    let lastMonth = '';
    calendar.forEach((day, index) => {
      const month = day.dateKey.slice(5, 7);
      if (month !== lastMonth) {
        labels.set(Math.floor(index / 7), t("Month {0}", { "0": Number(month) }));
        lastMonth = month;
      }
    });
    return labels;
  }, [calendar]);

  // 有活动的天数
  const activeDays = calendar.filter((day) => day.depth > 0).length;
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
        recovered:
          acc.recovered + day.recoveredDownloadCompleted,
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

  const coverageStart = formatCoverageDate(
    snapshot?.coverage.trackingStartedAt ?? 0,
  );
  const coverageGapAt = snapshot?.coverage.coverageGapAt ?? null;

  const renderContent = () => {
    if (activity.state === 'loading') {
      return (
        <StateBlock role="status" aria-live="polite">
          {t("Loading activity data...")}
        </StateBlock>
      );
    }
    if (activity.state === 'unavailable') {
      return (
        <StateBlock role="alert">
          {t("Activity data unavailable")}
          <RetryButton type="button" onClick={activity.retry}>
            {t("Retry")}
          </RetryButton>
        </StateBlock>
      );
    }

    return (
      <>
        <CalendarFrame>
          <WeekdayColumn aria-hidden="true">
            <WeekdayLabel $row={1}>{t("Mon")}</WeekdayLabel>
            <WeekdayLabel $row={3}>{t("Wed")}</WeekdayLabel>
            <WeekdayLabel $row={5}>{t("Fri")}</WeekdayLabel>
          </WeekdayColumn>
          <CalendarArea>
            <MonthRow aria-hidden="true">
              {Array.from({ length: 53 }, (_, weekIndex) => (
                <MonthSlot key={weekIndex}>
                  {monthLabels.get(weekIndex) ?? ''}
                </MonthSlot>
              ))}
            </MonthRow>
            <Calendar
              role="grid"
              aria-label={t("Task activity calendar")}
              aria-rowcount={7}
              aria-colcount={53}
            >
              {calendar.map((day) => (
                <Cell
                  key={day.dateKey}
                  role="gridcell"
                  $depth={day.depth}
                  $untracked={day.untracked}
                  title={day.title}
                  aria-label={day.title}
                />
              ))}
            </Calendar>
          </CalendarArea>
        </CalendarFrame>
        <Legend role="img" aria-label={t("Task activity intensity legend")}>
          <TileCaption $compact={compact}>
            {t("Today: submitted {0} · completed {1}", { "0": today.submitted, "1": today.downloadCompleted })}
          </TileCaption>
          <span>{t("Less")}</span>
          <LegendCell $depth={0} />
          <LegendCell $depth={1} />
          <LegendCell $depth={2} />
          <LegendCell $depth={3} />
          <LegendCell $depth={4} />
          <span>{t("More")}</span>
        </Legend>
        <Notice>
          {totals.submitted + totals.downloadCompleted === 0 ? (
            <span>{t("No activity data")}</span>
          ) : (
            <span>
              {t("Total: submitted {0} · completed {1}", { "0": totals.submitted, "1": totals.downloadCompleted })}
              {totals.recovered > 0 ? t("  · Recovered {0}", { "0": totals.recovered }) : ''}
            </span>
          )}
          <span>{t("Coverage since {0} · {1} days · {2} active days", { "0": coverageStart, "1": coverageDays, "2": activeDays })}</span>
          {coverageGapAt !== null ? (
            <span>{t("Coverage gap {0}", { "0": formatCoverageDate(coverageGapAt) })}</span>
          ) : null}
          {activity.state === 'stale' ? (
            <>
              <span>{t("Data may be out of date")}</span>
              <RetryButton type="button" onClick={activity.retry}>
                {t("Retry")}
              </RetryButton>
            </>
          ) : null}
        </Notice>
      </>
    );
  };

  return (
    <DashboardTile label={t("Activity")} compact={compact}>
      {renderContent()}
    </DashboardTile>
  );
};
