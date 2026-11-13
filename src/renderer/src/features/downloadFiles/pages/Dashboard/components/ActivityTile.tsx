import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { Aria2TaskDay } from '../../../../../../../main/utils/aria2/types/monitor';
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
const Cell = styled.span<{ $depth: number }>`
  width: 100%;
  min-height: 6px;
  aspect-ratio: 1;
  border-radius: 2px;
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

/** 活动磁贴属性 */
export interface ActivityTileProps {
  /** 每日任务统计 */
  days: Aria2TaskDay[];
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/** 日历天数 */
const CALENDAR_DAYS = 371;

/**
 * 活动日历磁贴
 * @param props 活动属性
 * @returns 活动磁贴
 */
export const ActivityTile: React.FC<ActivityTileProps> = ({
  days,
  span,
}: ActivityTileProps) => {
  const level = getTileContentLevel(span ?? { w: 1, h: 1 });
  const compact = level === 'compact';

  // 构建最近 371 天日历
  const calendar = useMemo(() => {
    const map = new Map(days.map((day) => [day.dateKey, day]));
    const result: Array<{
      dateKey: string;
      depth: number;
      tracked: boolean;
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
      const entry = map.get(dateKey);
      const count = entry ? entry.added + entry.completed + entry.failed : 0;
      const depth =
        count <= 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 2 : count <= 7 ? 3 : 4;
      result.push({
        dateKey,
        depth,
        tracked: entry !== undefined,
        title: `${dateKey}：新增 ${entry?.added ?? 0}，完成 ${
          entry?.completed ?? 0
        }，失败 ${entry?.failed ?? 0}`,
      });
    }

    return result;
  }, [days]);

  // 月份标签
  const monthLabels = useMemo(() => {
    const labels = new Map<number, string>();
    let lastMonth = '';
    calendar.forEach((day, index) => {
      const month = day.dateKey.slice(5, 7);
      if (month !== lastMonth) {
        labels.set(Math.floor(index / 7), `${Number(month)}月`);
        lastMonth = month;
      }
    });
    return labels;
  }, [calendar]);

  // 有记录的天数
  const trackedDays = calendar.filter((day) => day.tracked).length;
  // 覆盖率（有记录时至少展示 1%）
  const coverage =
    trackedDays > 0
      ? Math.max(1, Math.round((trackedDays / CALENDAR_DAYS) * 100))
      : 0;
  // 活动总次数
  const total = days.reduce(
    (sum, day) => sum + day.added + day.completed + day.failed,
    0,
  );

  return (
    <DashboardTile label="活动" compact={compact}>
      <CalendarFrame>
        <WeekdayColumn aria-hidden="true">
          <WeekdayLabel $row={1}>一</WeekdayLabel>
          <WeekdayLabel $row={3}>三</WeekdayLabel>
          <WeekdayLabel $row={5}>五</WeekdayLabel>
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
            aria-label="任务活动日历"
            aria-rowcount={7}
            aria-colcount={53}
          >
            {calendar.map((day) => (
              <Cell
                key={day.dateKey}
                role="gridcell"
                $depth={day.depth}
                title={day.title}
                aria-label={day.title}
              />
            ))}
          </Calendar>
        </CalendarArea>
      </CalendarFrame>
      <Legend role="img" aria-label="任务活动强度图例">
        <TileCaption $compact={compact}>
          {trackedDays > 0
            ? `共 ${total} 次 · 覆盖 ${coverage}%`
            : '暂无活动数据'}
        </TileCaption>
        <span>少</span>
        <LegendCell $depth={0} />
        <LegendCell $depth={1} />
        <LegendCell $depth={2} />
        <LegendCell $depth={3} />
        <LegendCell $depth={4} />
        <span>多</span>
      </Legend>
    </DashboardTile>
  );
};
